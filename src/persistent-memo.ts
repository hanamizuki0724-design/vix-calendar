import { compareRevisions, mergeBatch, isRevision } from './memo-sync.ts'
import type { MemoState, Revision } from './memo-sync.ts'

export type MemoFirebaseConfig = {
  apiKey: string; authDomain: string; projectId: string; appId: string
}
export function firebaseConfig(value: unknown): MemoFirebaseConfig | undefined {
  if (!value || typeof value !== 'object') return
  const c = value as Partial<MemoFirebaseConfig>
  if (typeof c.apiKey !== 'string' || !/^[\w-]+$/.test(c.apiKey) ||
    typeof c.projectId !== 'string' || !/^[a-z][a-z0-9-]+$/.test(c.projectId) ||
    c.authDomain !== c.projectId + '.firebaseapp.com' ||
    typeof c.appId !== 'string' || !/^1:\d+:web:[a-f0-9]+$/.test(c.appId)) return
  return c as MemoFirebaseConfig
}

type User = {uid: string}
type App = object
type Auth = object
type Db = object
type Ref = object
type Snapshot = {id:string; exists():boolean; data():unknown}
type Remote = {
  listen(next:(rows:Snapshot[])=>void, fail:()=>void):()=>void
  put(revision:Revision):Promise<Revision>
}
type Ui = {connect:HTMLButtonElement; disconnect:HTMLButtonElement; status:HTMLElement}
type StateUpdate = (fn:(state:MemoState)=>MemoState)=>void

export function withFirebaseAccount(state:MemoState, uid:string):MemoState {
  const account = 'firebase:' + uid
  if (state.account === account) return state
  if (state.account?.startsWith('firebase:')) throw Error('メモのアカウントが異なります')
  return {...state,account,seen:[],pending:Object.keys(state.revisions)}
}

export function acceptCloudRows(state:MemoState, rows:Revision[]):MemoState {
  const merged = mergeBatch(state,rows)
  const remote = new Map(rows.map(r=>[r.day,r]))
  return {...merged,pending:merged.pending.filter(day=>{
    const received=remote.get(day)
    return !received || compareRevisions(received,merged.revisions[day]) < 0
  })}
}

export async function loadFirebaseMemo(config:MemoFirebaseConfig, ui:Ui, read:()=>MemoState, update:StateUpdate) {
  const version = 'https://www.gstatic.com/firebasejs/13.5.1/'
  const module = (name:string) => import(/* @vite-ignore */ version + name + '.js')
  const [appSdk,authSdk,dbSdk] = await Promise.all([
    module('firebase-app') as Promise<{initializeApp(config:MemoFirebaseConfig):App}>,
    module('firebase-auth') as Promise<{
      getAuth(app:App):Auth; setPersistence(auth:Auth,storage:object):Promise<void>; browserLocalPersistence:object;
      GoogleAuthProvider:new()=>object; signInWithPopup(auth:Auth,provider:object):Promise<unknown>;
      signOut(auth:Auth):Promise<void>; onAuthStateChanged(auth:Auth,fn:(user:User|null)=>void):()=>void
    }>,
    module('firebase-firestore') as Promise<{
      getFirestore(app:App):Db; collection(db:Db,...path:string[]):Ref; doc(db:Db,...path:string[]):Ref;
      onSnapshot(ref:Ref,options:{includeMetadataChanges:boolean},cb:(s:{metadata:{fromCache:boolean;hasPendingWrites:boolean};docs:Snapshot[]})=>void,fail:()=>void):()=>void;
      runTransaction<T>(db:Db,fn:(transaction:{get(ref:Ref):Promise<Snapshot>;set(ref:Ref,data:Revision):void})=>Promise<T>):Promise<T>
    }>,
  ])
  const {apiKey,authDomain,projectId,appId}=config
  const app=appSdk.initializeApp({apiKey,authDomain,projectId,appId})
  const auth=authSdk.getAuth(app)
  const db=dbSdk.getFirestore(app)
  await authSdk.setPersistence(auth,authSdk.browserLocalPersistence)
  function remoteFor(uid:string):Remote {
    const path=['memoUsers',uid,'days']
    return {
      listen(next,fail) {
        return dbSdk.onSnapshot(dbSdk.collection(db,...path),{includeMetadataChanges:true}, s=>{
          if (!s.metadata.fromCache && !s.metadata.hasPendingWrites) next(s.docs)
        },fail)
      },
      put(local) {
        const ref=dbSdk.doc(db,...path,local.day)
        return dbSdk.runTransaction(db,async tx=>{
          const previous=await tx.get(ref)
          if (previous.exists()) {
            const cloud=previous.data()
            if (!isRevision(cloud) || cloud.day!==local.day) throw Error('クラウドのメモ形式が不正です')
            if (compareRevisions(cloud,local)>=0) return cloud
          }
          tx.set(ref,local)
          return local
        })
      },
    }
  }

  let current:Remote | undefined
  let unsubscribe: (()=>void) | undefined
  let ready=false
  let running=false
  async function flush() {
    const remote=current
    if (!remote || !ready || running || !read().pending.length) return
    running=true
    try {
      while (current===remote && ready) {
        const state=read()
        const batch=state.pending.slice(0,8).map(day=>state.revisions[day])
        if (!batch.length) break
        const accepted=await Promise.all(batch.map(r=>remote.put(r)))
        if (current===remote) update(s=>acceptCloudRows(s,accepted))
      }
      if (current===remote) ui.status.textContent='同期しました。次に開くと自動で接続します。'
    } catch {
      if (current===remote) ui.status.textContent='同期を待っています。変更はこのブラウザーに保存されています。'
    } finally { running=false }
  }
  ui.connect.onclick=()=>{
    ui.connect.disabled=true
    ui.status.textContent='同期に使うGoogleアカウントを選んでください。'
    void authSdk.signInWithPopup(auth,new authSdk.GoogleAuthProvider()).catch(()=>{
      ui.status.textContent='Googleに接続できませんでした。もう一度お試しください。'
    }).finally(()=>{ui.connect.disabled=false})
  }
  ui.disconnect.onclick=()=>{ void authSdk.signOut(auth).catch(()=>{
    ui.status.textContent='同期を停止できませんでした。もう一度お試しください。'
  }) }
  authSdk.onAuthStateChanged(auth,user=>{
    unsubscribe?.()
    ready=false
    current=undefined
    const uid=user?.uid
    const allowed=Boolean(uid && (!read().account?.startsWith('firebase:') || read().account==='firebase:' + uid))
    ui.connect.hidden=allowed
    ui.disconnect.hidden=!allowed
    if (!uid || !allowed) {
      ui.status.textContent=user
        ? 'カレンダーの所有者のGoogleアカウントで接続してください。'
        : '初回だけGoogleで接続すると、次回から自動で同期します。'
      if (user) void authSdk.signOut(auth).catch(()=>{})
      return
    }
    const remote=remoteFor(uid)
    current=remote
    ui.status.textContent='メモを同期しています。'
    unsubscribe=remote.listen(snapshots=>{
      if (current!==remote) return
      try {
        const revisions=snapshots.map(s=>({id:s.id,value:s.data()})).map(({id,value})=>{
          if (!isRevision(value) || value.day!==id) throw Error()
          return value
        })
        update(s=>acceptCloudRows(withFirebaseAccount(s,uid),revisions))
        ready=true
        if (read().pending.length) void flush()
        else ui.status.textContent='同期しました。次に開くと自動で接続します。'
      } catch {
        ready=false
        ui.status.textContent='同期データを読み込めませんでした。このブラウザーのメモはそのままです。'
      }
    },()=>{
      if (current!==remote) return
      ready=false
      ui.status.textContent='クラウドの同期設定を確認してください。メモはこのブラウザーに保存されます。'
    })
  })
  window.addEventListener('online',()=>void flush())
  setInterval(()=>void flush(),30_000)
  return flush
}
