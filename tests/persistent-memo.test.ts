import { expect, it } from 'vitest'
import { currentNotes, editNotes, readMemoState } from '../src/memo-sync.ts'
import { acceptCloudRows, firebaseConfig, withFirebaseAccount } from '../src/persistent-memo.ts'

it('DriveからFirestoreへ移行しても保存済みメモと削除が残る',()=>{
  const day='2026-12-18'
  const deletedDay='2026-12-19'
  const before=editNotes(readMemoState({[day]:'既存',[deletedDay]:'削除対象'}),{[day]:'既存'},200,()=> 'deleted')
  const linked=withFirebaseAccount({...before,account:'drive-owner',seen:['old']},'uid')
  expect(currentNotes(linked)).toEqual({[day]:'既存'})
  expect(linked.pending.sort()).toEqual([day,deletedDay])
  expect(linked.revisions[deletedDay].text).toBeNull()
  expect(linked.seen).toEqual([])
  expect(()=>withFirebaseAccount(linked,'different')).toThrow()
})
it('同期中に追加した新しい変更を未送信として保持する',()=>{
  const day='2026-12-18'
  const old=editNotes(readMemoState({}),{[day]:'最初'},200,()=> 'first')
  const next=editNotes(old,{},201,()=> 'delete')
  const merged=acceptCloudRows(next,[old.revisions[day]])
  expect(currentNotes(merged)).toEqual({})
  expect(merged.pending).toEqual([day])
  expect(acceptCloudRows(merged,[next.revisions[day]]).pending).toEqual([])
})
it('認証用ドメインがFirebaseプロジェクトに一致する設定だけを使う',()=>{
  const config={projectId:'memo-test',authDomain:'memo-test.firebaseapp.com',apiKey:'test-key',appId:'1:123:web:deadbeef'}
  expect(firebaseConfig(config)).toEqual(config)
  expect(firebaseConfig({...config,authDomain:'wrong.firebaseapp.com'})).toBeUndefined()
})
