import { readFile, writeFile } from 'node:fs/promises'
import { firebaseConfig } from '../src/persistent-memo.ts'

const input=process.env.FIREBASE_MEMO_WEB_CONFIG
if (input) {
  let supplied:unknown
  try { supplied=JSON.parse(input) } catch { throw Error('Firebaseウェブ設定のJSON形式が不正です') }
  const config=firebaseConfig(supplied)
  if (!config) throw Error('Firebaseウェブ設定の項目が不正です')
  const {apiKey,authDomain,projectId,appId}=config
  const path='dist/data/memo-sync.json'
  const existing=JSON.parse(await readFile(path,'utf8')) as {googleClientId?:unknown}
  await writeFile(path,JSON.stringify({...existing,firebase:{apiKey,authDomain,projectId,appId}},null,2)+'\n')
}
