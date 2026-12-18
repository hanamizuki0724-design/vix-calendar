import { firebaseConfig, loadFirebaseMemo } from './persistent-memo.ts'
import { DriveFailure, driveScope, privateDrive, syncNotes } from './memo-sync.ts'
import type { MemoState } from './memo-sync.ts'

type GoogleToken = {access_token?:string; expires_in?:string|number; scope?:string}
type GoogleWindow = Window & {google?:{accounts:{oauth2:{
  initTokenClient(settings: {
    client_id:string; scope:string; include_granted_scopes:boolean;
    callback:(result: GoogleToken) => void; error_callback:() => void;
  }): {requestAccessToken(options:{prompt:string}):void}
}}}}

export function setupMemoConnection(read: () => MemoState, update: (fn: (state: MemoState) => MemoState) => void) {
  const button = document.getElementById('memo-sync-connect') as HTMLButtonElement
  const disconnect = document.getElementById('memo-sync-disconnect') as HTMLButtonElement
  const status = document.getElementById('memo-sync-status')!
  let connection: {drive:ReturnType<typeof privateDrive>;expires:number} | undefined
  let running = false
  let persistentRefresh: (()=>Promise<void>) | undefined
  function disconnected(message: string) {
    connection = undefined
    button.hidden = false
    button.disabled = false
    disconnect.hidden = true
    status.textContent = message
  }
  async function refresh() {
    if (persistentRefresh) return persistentRefresh()
    const selected = connection
    if (!selected || running) return
    if (Date.now() >= selected.expires) {
      disconnected('同期のログイン期限が切れました。Googleで再接続すると再開します。')
      return
    }
    running = true
    try {
      await syncNotes(selected.drive,read,fn => {
        if (connection !== selected) throw Error()
        update(fn)
      })
      if (connection === selected) status.textContent = '同期しました。'
    } catch (error) {
      if (connection !== selected) return
      if (error instanceof DriveFailure && error.status === 409) {
        disconnected('このブラウザーのメモを同期した元のGoogleアカウントを選んでください。')
      } else if (error instanceof DriveFailure && error.status === 401) {
        disconnected('同期のログイン期限が切れました。Googleで再接続してください。')
      } else {
        status.textContent = '同期できませんでした。メモはこのブラウザーに保存されており、後で再試行します。'
      }
    } finally { running = false }
  }

  async function init() {
    try {
      const response = await fetch(import.meta.env.BASE_URL + 'data/memo-sync.json')
      if (!response.ok) throw Error()
      const {googleClientId,firebase} = await response.json() as {googleClientId?:string|null;firebase?:unknown}
      const config=firebaseConfig(firebase)
      if (config) {
        persistentRefresh=await loadFirebaseMemo(config,{connect:button,disconnect,status},read,update)
        return
      }
      if (typeof googleClientId !== 'string' || !/^[-\w]+\.apps\.googleusercontent\.com$/.test(googleClientId)) {
        status.textContent = '端末間の同期は準備中です。メモはこのブラウザーに保存されます。'
        return
      }
      // Load the official sign-in client only for a configured deployment.
      await new Promise<void>((resolve,reject) => {
        const script = document.createElement('script')
        script.src = 'https://accounts.google.com/gsi/client'
        script.onload = () => resolve()
        script.onerror = () => reject(Error())
        document.head.append(script)
      })
      const oauth = (window as GoogleWindow).google?.accounts.oauth2
      if (!oauth) throw Error()
      const client = oauth.initTokenClient({
        client_id:googleClientId,scope:driveScope,include_granted_scopes:false,
        error_callback:() => disconnected('Googleの接続画面が閉じられました。'),
        callback:result => {
          const seconds = Number(result.expires_in)
          if (!result.access_token || !result.scope?.split(' ').includes(driveScope) ||
            !Number.isFinite(seconds) || seconds <= 0) {
            disconnected('Google Driveへのアクセスを確認できませんでした。')
            return
          }
          connection = {drive:privateDrive(result.access_token),expires:Date.now() + seconds * 1000}
          button.hidden = true
          disconnect.hidden = false
          status.textContent = 'メモを同期しています。'
          void refresh()
        },
      })
      button.onclick = () => {
        status.textContent = 'PCとスマホで同じGoogleアカウントを選んでください。'
        try { client.requestAccessToken({prompt:'select_account'}) }
        catch { disconnected('Googleの接続画面を開けませんでした。') }
      }
      disconnect.onclick = () => disconnected('同期を停止しました。メモはこのブラウザーに残ります。')
      button.hidden = false
      status.textContent = '接続すると、保存済みメモを自分のGoogle Driveのアプリ専用領域と同期します。'
      window.addEventListener('online',() => void refresh())
      document.addEventListener('visibilitychange',() => { if (!document.hidden) void refresh() })
      setInterval(() => { if (!document.hidden) void refresh() },30_000)
    } catch {
      status.textContent = 'Googleの接続設定を読み込めませんでした。メモはこのブラウザーに保存されます。'
    }
  }
  void init()
  return refresh
}
