import { expect, it } from 'vitest'
import { currentNotes, editNotes, readMemoState, syncNotes } from '../src/memo-sync.ts'
import type { MemoState } from '../src/memo-sync.ts'

const day = '2026-12-18'
function device(initial = readMemoState({})) {
  let state = initial
  return {read:() => state, update:(change:(state:MemoState)=>MemoState) => { state = change(state) }}
}
function driveFor(account: string) {
  const batches: MemoState['revisions'][string][][] = []
  return {
    account:async () => account,
    fileIds:async () => batches.map((_,i) => String(i)),
    read:async (file:string) => batches[Number(file)],
    write:async (revisions:MemoState['revisions'][string][]) => String(batches.push(structuredClone(revisions)) - 1),
  }
}
it('Googleアカウント内で編集、削除、復元を端末間で同期する',async () => {
  const pc = device(readMemoState({[day]:'既存のメモ'}))
  const phone = device()
  const owner = driveFor('owner')
  await syncNotes(owner,pc.read,pc.update)
  await syncNotes(owner,phone.read,phone.update)
  expect(currentNotes(phone.read())).toEqual({[day]:'既存のメモ'})
  phone.update(s => editNotes(s,{},200,() => 'delete'))
  await syncNotes(owner,phone.read,phone.update)
  await syncNotes(owner,pc.read,pc.update)
  expect(currentNotes(pc.read())).toEqual({})
  pc.update(s => editNotes(s,{[day]:'復元したメモ'},201,() => 'undo'))
  await syncNotes(owner,pc.read,pc.update)
  await syncNotes(owner,phone.read,phone.update)
  expect(currentNotes(phone.read())).toEqual({[day]:'復元したメモ'})
})
it('異なるGoogleアカウントへメモを送らない',async () => {
  const pc = device()
  await syncNotes(driveFor('owner'),pc.read,pc.update)
  pc.update(s => editNotes(s,{[day]:'未送信'},200,() => 'edit'))
  const other = driveFor('different')
  await expect(syncNotes(other,pc.read,pc.update)).rejects.toMatchObject({status:409})
  expect(await other.fileIds()).toEqual([])
  expect(pc.read().pending).toEqual([day])
})
it('失敗時に未送信メモを保持し、再試行中の編集も後続の同期へ残す',async () => {
  const pc = device()
  pc.update(s => editNotes(s,{[day]:'1回目'},200,() => 'first'))
  const owner = driveFor('owner')
  await expect(syncNotes({...owner,write:async () => { throw Error('通信失敗') }},pc.read,pc.update)).rejects.toThrow()
  await syncNotes({...owner,write:async entries => {
    pc.update(s => editNotes(s,{[day]:'2回目'},201,() => 'second'))
    return owner.write(entries)
  }},pc.read,pc.update)
  expect(pc.read().pending).toEqual([day])
  await syncNotes(owner,pc.read,pc.update)
  expect(pc.read().pending).toEqual([])
  expect(currentNotes(pc.read())).toEqual({[day]:'2回目'})
})
