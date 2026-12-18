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
      sendSignInLinkToEmail(auth:Auth,email:string,settings:{url:string;handleCodeInApp:true}):Promise<void>;
      isSignInWithEmailLink(auth:Auth,url:string):boolean;
      signInWithEmailLink(auth:Auth,email:string,url:string):Promise<unknown>;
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
  const form=document.getElementById('memo-sync-email-form') as HTMLFormElement
  const emailField=document.getElementById('memo-sync-email') as HTMLInputElement
  const submit=document.getElementById('memo-sync-email-submit') as HTMLButtonElement
  const emailKey='vix-memo-sign-in-email'
  const link=window.location.href
  let completing=authSdk.isSignInWithEmailLink(auth,link)
  let nextSend=0
  ui.connect.textContent='メールでメモを同期'

  async function complete(email:string) {
    submit.disabled=true
    try {
      await authSdk.signInWithEmailLink(auth,email,link)
      completing=false
      const clean=new URL(import.meta.env.BASE_URL,window.location.origin)
      window.history.replaceState(null,'',clean)
      try { localStorage.removeItem(emailKey) } catch { /* Sign-in is already complete. */ }
      emailField.value=''
      form.hidden=true
    } catch {
      ui.status.textContent='メールリンクまたはアドレスを確認してください。期限切れなら新しいリンクを送ってください。'
      form.hidden=false
    } finally { submit.disabled=false }
  }

  ui.connect.onclick=()=>{
    if (completing) {
      completing=false
      window.history.replaceState(null,'',new URL(import.meta.env.BASE_URL,window.location.origin))
      submit.textContent='ログインリンクを送る'
      ui.connect.textContent='メールでメモを同期'
    }
    form.hidden=false
    emailField.focus()
  }
  form.onsubmit=event=>{
    event.preventDefault()
    if (!form.reportValidity()) return
    const email=emailField.value.trim()
    if (completing) { void complete(email); return }
    if (Date.now()<nextSend) {
      ui.status.textContent='少し待ってから、もう一度お試しください。'
      return
    }
    submit.disabled=true
    nextSend=Date.now()+60_000
    const url=new URL(import.meta.env.BASE_URL,window.location.origin).href
    void authSdk.sendSignInLinkToEmail(auth,email,{url,handleCodeInApp:true}).then(()=>{
      try { localStorage.setItem(emailKey,email) } catch { /* The recipient can enter it again. */ }
      ui.status.textContent='ログインリンクを送りました。この端末でメールのリンクを開いてください。'
      emailField.value=''
      form.hidden=true
    }).catch(()=>{
      ui.status.textContent='メールリンクを送信できませんでした。時間をおいてお試しください。'
    }).finally(()=>{submit.disabled=false})
  }
  if (completing) {
    form.hidden=false
    submit.textContent='このアドレスでログイン'
    ui.connect.textContent='新しいログインリンクを送る'
    ui.connect.hidden=false
    let saved:string|null=null
    try { saved=localStorage.getItem(emailKey) } catch { /* Ask on the form instead. */ }
    if (saved) void complete(saved)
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
    if (allowed) form.hidden=true
    ui.connect.hidden=allowed
    ui.disconnect.hidden=!allowed
    if (!uid || !allowed) {
      ui.status.textContent=user
        ? 'カレンダーの所有者のメールアドレスで接続してください。'
        : completing ? 'リンクを受け取ったメールアドレスを入力してください。' : '初回だけメールで接続すると、次回から自動で同期します。'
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
