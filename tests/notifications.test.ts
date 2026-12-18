import { expect, it, vi } from 'vitest'
import type { Data } from '../src/domain.ts'
import { checkWarning, lineCredentials, push, reserve, summarize } from '../scripts/notifications.ts'
import type { Ledger, Message } from '../scripts/notifications.ts'
const now = new Date('2027-01-08T21:47:00Z')
const ledger = ():Ledger => ({messages:{},signal:null})
const job = (id: string, kind: Message['kind'] = 'warning'):Message => ({id,kind,text:'通知本文'})
it('上限と下限に移った時だけ通知する', () => {
  const state = ledger()
  const data: Data = {events:[], seedChecked:'2026-12-17', speeches:{}, fear:null, vix:null,
    status:{vix:{ok:true,url:'fixture',checkedAt:now.toISOString()}}}
  const check = (date:string, close:number, previous:number) => {
    data.vix = {date,close,previous}
    return checkWarning(data,state,15,25)
  }
  expect(check('2027-01-04',25,20)?.text).toContain('上限')
  expect(check('2027-01-05',31,25)).toBeUndefined()
  expect(check('2027-01-06',15,31)?.text).toContain('下限')
  expect(check('2027-01-07',20,15)).toBeUndefined()
  expect(check('2027-01-08',14,20)?.text).toContain('下限')
})
it('同じ通知を重複登録せず、180通と200通で制限する', () => {
  const state = ledger()
  for (let n = 0; n < 180; n++) expect(reserve(state, job(String(n)), now)).toBe(true)
  expect(reserve(state,job('0'),now)).toBe(false)
  expect(reserve(state,job('speech','speech'),now)).toBe(false)
  for (let n = 180; n < 200; n++) expect(reserve(state,job(String(n),'morning'),now)).toBe(true)
  expect(reserve(state,job('200','morning'),now)).toBe(false)
  expect(reserve(state,job('next'),new Date('2027-01-31T15:00:00Z'))).toBe(true)
})
it('不明な送信を同じキーで再試行し、受付済み409を成功にする', async () => {
  const state = ledger()
  reserve(state,job('retry'),now)
  const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(Error('timeout')).mockResolvedValueOnce(new Response(null,{
    status:409,headers:{'x-line-accepted-request-id':'sample'},
  }))
  const pair = {token:'test-token',to:'test-id'}
  expect(await push(state.messages.retry,pair,now,mock,async () => {})).toBe('accepted')
  expect(mock.mock.calls[0][1]?.headers).toEqual(mock.mock.calls[1][1]?.headers)
  expect(await push(state.messages.retry,pair,new Date('2027-01-10T00:00:00Z'),mock)).toBe('unknown')
  expect(mock).toHaveBeenCalledTimes(2)
})
it('LINEは明示的にオンの場合だけ有効、OpenAIは未設定で呼ばない', async () => {
  expect(lineCredentials({LINE_CHANNEL_ACCESS_TOKEN:'x',LINE_USER_ID:'y'})).toBeNull()
  expect(lineCredentials({LINE_ENABLED:'true',LINE_CHANNEL_ACCESS_TOKEN:'x',LINE_USER_ID:'y'})).toEqual({token:'x',to:'y'})
  const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:503}))
  const item = {id:'1',at:now.toISOString(),title:'題名',speaker:'発言者',url:'https://example.test',text:'本文'}
  expect(await summarize(item,{},mock)).toBe('')
  expect(mock).not.toHaveBeenCalled()
  expect(await summarize(item,{OPENAI_API_KEY:'test',OPENAI_MODEL:'test'},mock)).toBe('')
  expect(mock).toHaveBeenCalledTimes(1)
})
