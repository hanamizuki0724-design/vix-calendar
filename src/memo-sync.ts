import { validDate } from './domain.ts'

export type Notes = Record<string, string>
export type Revision = { day: string; text: string | null; stamp: number; id: string }
export type MemoState = {
  version: 2
  account: string | null
  revisions: Record<string, Revision>
  pending: string[]
  seen: string[]
}
export function validatedNotes(raw: unknown): Notes {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error()
  const entries = Object.entries(raw)
  if (entries.length > 5000 || entries.some(([day, value]) =>
    !validDate(day) || typeof value !== 'string' || !value.trim() || value.length > 5000)) throw Error()
  return Object.fromEntries(entries)
}
export function isRevision(raw: unknown): raw is Revision {
  if (!raw || typeof raw !== 'object') return false
  const r = raw as Partial<Revision>
  return validDate(r.day) && typeof r.id === 'string' && /^[\w-]{1,80}$/.test(r.id) &&
    typeof r.stamp === 'number' && Number.isSafeInteger(r.stamp) && r.stamp >= 0 &&
    (r.text === null || typeof r.text === 'string' && r.text.trim().length > 0 && r.text.length <= 5000)
}
export function readMemoState(raw: unknown): MemoState {
  if (raw && typeof raw === 'object' && 'version' in raw && raw.version === 2) {
    const state = raw as MemoState
    if (!(state.account === null || typeof state.account === 'string') ||
      !state.revisions || typeof state.revisions !== 'object' ||
      !Object.entries(state.revisions).every(([day,r]) => isRevision(r) && r.day === day) ||
      !Array.isArray(state.pending) || !state.pending.every(day => validDate(day) && state.revisions[day]) ||
      !Array.isArray(state.seen) || !state.seen.every(id => typeof id === 'string')) throw Error()
    return state
  }
  const revisions = Object.fromEntries(Object.entries(validatedNotes(raw)).map(([day,text]) =>
    [day,{day,text,stamp:0,id:'legacy-' + day}]))
  return {version:2,account:null,revisions,pending:Object.keys(revisions),seen:[]}
}
export function currentNotes(state: MemoState): Notes {
  return Object.fromEntries(Object.values(state.revisions).flatMap(r => r.text === null ? [] : [[r.day,r.text]]))
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2,'0')).join('')
export function editNotes(state: MemoState, notes: Notes, now = Date.now(), createId = newId) {
  const previous = currentNotes(state)
  const revisions = {...state.revisions}
  const pending = new Set(state.pending)
  for (const day of new Set([...Object.keys(previous), ...Object.keys(notes)])) {
    if (previous[day] === notes[day]) continue
    revisions[day] = {day,text:notes[day] ?? null,stamp:Math.max(now,(revisions[day]?.stamp ?? 0) + 1),id:createId()}
    pending.add(day)
  }
  return {...state,revisions,pending:[...pending]}
}
export function compareRevisions(a:Revision,b:Revision) {
  if (a.stamp !== b.stamp) return a.stamp > b.stamp ? 1 : -1
  if (a.id !== b.id) return a.id > b.id ? 1 : -1
  const first=a.text ?? '', second=b.text ?? ''
  return first === second ? 0 : first > second ? 1 : -1
}
export function mergeBatch(state: MemoState, incoming: Revision[], file?: string) {
  const revisions = {...state.revisions}
  const pending = new Set(state.pending)
  for (const revision of incoming) {
    const local = revisions[revision.day]
    if (!local || compareRevisions(revision,local)>0) {
      revisions[revision.day] = revision
      pending.delete(revision.day)
    }
  }
  return {...state,revisions,pending:[...pending],seen:file === undefined ? state.seen : [...new Set([...state.seen,file])]}
}

export const driveScope = 'https://www.googleapis.com/auth/drive.appdata'
const api = 'https://www.googleapis.com/drive/v3'
const prefix = 'vix-memos-v1-'
export class DriveFailure extends Error {
  readonly status: number

  constructor(status: number) {
    super('Google Drive に接続できません')
    this.status=status
  }
}
export function privateDrive(token: string, fetcher: typeof fetch = fetch) {
  async function call(url: string, init?: RequestInit) {
    const headers = new Headers(init?.headers)
    headers.set('Authorization','Bearer ' + token)
    const reply = await fetcher(url,{...init,headers,redirect:'error',signal:AbortSignal.timeout(15000)})
    if (!reply.ok) throw new DriveFailure(reply.status)
    return reply.json() as Promise<unknown>
  }
  return {
    async account() {
      const body = await call(api + '/about?fields=user(permissionId)') as {user?:{permissionId?:string}}
      if (typeof body.user?.permissionId !== 'string' || !body.user.permissionId) throw Error()
      return body.user.permissionId
    },
    async fileIds() {
      const files: string[] = []
      let pageToken: string | undefined
      do {
        const params = new URLSearchParams({spaces:'appDataFolder',fields:'nextPageToken,files(id)',pageSize:'100',
          q:"name contains '" + prefix + "' and trashed = false"})
        if (pageToken) params.set('pageToken',pageToken)
        const page = await call(api + '/files?' + params) as {nextPageToken?:string;files?:{id:string}[]}
        if (!Array.isArray(page.files) || !page.files.every(f => typeof f.id === 'string')) throw Error()
        files.push(...page.files.map(f => f.id))
        pageToken = page.nextPageToken
      } while (pageToken)
      return files
    },
    async read(file: string) {
      const batch = await call(api + '/files/' + encodeURIComponent(file) + '?alt=media') as {version?:number;revisions?:unknown[]}
      if (batch.version !== 1 || !Array.isArray(batch.revisions) || batch.revisions.length > 50 ||
        !batch.revisions.every(isRevision)) throw Error()
      return batch.revisions
    },
    async write(revisions: Revision[]) {
      const uuid = newId()
      const separator = 'vix-' + uuid
      const headers = {'Content-Type':'multipart/related; boundary=' + separator}
      const body = [
        '--' + separator,'Content-Type: application/json; charset=UTF-8','',
        JSON.stringify({name:prefix + uuid + '.json',parents:['appDataFolder'],mimeType:'application/json'}),
        '--' + separator,'Content-Type: application/json; charset=UTF-8','',
        JSON.stringify({version:1,revisions}),'--' + separator + '--','',
      ].join('\r\n')
      const file = await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
        {method:'POST',headers,body}) as {id?:unknown}
      if (typeof file.id !== 'string') throw Error()
      return file.id
    },
  }
}
type Drive = ReturnType<typeof privateDrive>
export async function syncNotes(drive: Drive, read: () => MemoState, update: (fn: (s: MemoState) => MemoState) => void) {
  const account = await drive.account()
  if (read().account && read().account !== account) throw new DriveFailure(409)
  if (!read().account) update(s => ({...s,account}))
  for (const file of await drive.fileIds()) {
    if (read().seen.includes(file)) continue
    const batch = await drive.read(file)
    update(s => mergeBatch(s,batch,file))
  }
  const current = read()
  for (let i = 0; i < current.pending.length; i += 50) {
    const batch = current.pending.slice(i,i + 50).map(day => current.revisions[day])
    const file = await drive.write(batch)
    const sent = new Map(batch.map(r => [r.day,r.id]))
    update(s => ({...s,pending:s.pending.filter(day => sent.get(day) !== s.revisions[day].id),
      seen:[...new Set([...s.seen,file])]}))
  }
}
