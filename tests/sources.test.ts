import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { Data, Event } from '../src/domain.ts'
import { calendars, parseClose, parseFear, parseSpeeches, urls } from '../scripts/sources.ts'
import { createReader, robotsPolicy } from '../scripts/network.ts'
import { mergeEvents, updateCalendar, updateFear, updateMarket } from '../scripts/update.ts'

const fixture = (name: string) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8')
const now = new Date('2026-12-16T21:47:00Z')
const start = ():Data => ({events:[], seedChecked:'2026-12-17', fear:null, vix:null, status:{}, speeches:{}})
const cases = [
  ['fear.json', parseFear], ['cboe.csv', (text: string) => parseClose(text, false)],
  ['fred.csv', (text: string) => parseClose(text, true)],
  ['bls.ics', calendars.bls], ['bea.html', calendars.bea], ['fed.html', calendars.fed],
  ['boj.html', calendars.boj], ['census.html', calendars.census], ['ism.html', calendars.ism],
  ['fedSpeech.xml', (text: string) => parseSpeeches(text,'fedSpeech')],
  ['bojSpeech.xml', (text: string) => parseSpeeches(text,'bojSpeech')],
] as const
describe.each(cases)('%s', (name, parser) => {
  it('正常なデータを抽出', () => {
    const result = parser(fixture(name))
    expect(result).toBeTruthy()
    if (Array.isArray(result)) expect(result.length).toBeGreaterThan(0)
  })
  it.each(['', '<html>format replaced</html>'])('空や形式変更を拒否 %s', body => expect(() => parser(body)).toThrow())
})
it('Cboe失敗時にFREDへ切り替え、次回すべて失敗しても前回値を保持する', async () => {
  const data = start()
  const offline = async () => { throw new Error('offline') }
  await updateMarket(data, async address => {
    if (address === urls.fear) return fixture('fear.json')
    if (address === urls.fred) return fixture('fred.csv')
    return offline()
  }, now)
  expect(data.status.vix).toMatchObject({ok:true,url:urls.fred})
  expect(data.vix).toEqual({date:'2026-12-16',close:25,previous:19.1})
  const previous = structuredClone(data)
  await updateMarket(data, offline, now)
  expect(data.fear).toEqual(previous.fear)
  expect(data.vix).toEqual(previous.vix)
  expect(data.status.fear).toMatchObject({ok:false,succeededAt:now.toISOString()})
})
it('通信失敗した各カレンダーを維持し、別の取得元は更新できる', async () => {
  const data = start()
  data.events = [{date:'2027-01-01',time:null,name:'日銀会合',source:'boj'}]
  const get = vi.fn(async (url: string) => {
    if (url === urls.bls) return fixture('bls.ics')
    throw Error('offline')
  })
  await updateCalendar(data,get,now)
  for (const key of ['bea','fed','boj','census','ism']) expect(data.status[key].ok).toBe(false)
  expect(data.events).toContainEqual({date:'2027-01-01',time:null,name:'日銀会合',source:'boj'})
  expect(data.events).toContainEqual({date:'2027-01-08',time:'22:30',name:'米雇用統計',source:'bls'})
})
it('予定の急減を拒否する', () => {
  const rows = ['01','02','03','04'].map(day => ({date:'2027-01-' + day,time:null,name:'米CPI',source:'bls'} satisfies Event))
  expect(() => mergeEvents(rows,rows.slice(0,1),'bls','2026-12-17')).toThrow()
})
it('日銀は役職が明示された講演だけを抽出する', () => {
  const items = parseSpeeches(fixture('bojSpeech.xml'),'bojSpeech')
  expect(items).toHaveLength(1)
  expect(items[0].speaker).toBe('植田総裁')
})
it('robotsで許可されたパスだけを読み取り、通信障害を最大3回再試行する', async () => {
  const rules = 'User-agent: *\nDisallow: /private\nAllow: /private/sample\nCrawl-delay: 2'
  expect(robotsPolicy(rules,new URL('https://example.test/private/sample'))).toEqual({allow:true,delay:2000})
  const request = vi.fn<typeof fetch>(async target => {
    if (String(target).endsWith('robots.txt')) return new Response(rules)
    throw Error('network failure')
  })
  const noWait = (async () => undefined) as unknown as typeof import('node:timers/promises').setTimeout
  const get = createReader(request,noWait)
  await expect(get('https://example.test/private/forbidden')).rejects.toThrow('robots')
  expect(request).toHaveBeenCalledTimes(1)
  await expect(get('https://example.test/private/sample')).rejects.toThrow('network failure')
  expect(request).toHaveBeenCalledTimes(5)
})

it('同じ米国日付のCNN配信値で、第三者が掲載した初期値を更新する', async () => {
  const data = start()
  data.fear = {score:32,week:24,month:26,year:38,at:'2026-12-16T23:59:00.000Z',previous:null,via:'financial-context'}
  const get = async (url: string) => {
    if (url === urls.fear) return fixture('fear.json')
    throw Error('offline')
  }
  await updateMarket(data,get,new Date('2026-12-17T09:00:00Z'))
  expect(data.fear).toMatchObject({score:45.5,previous:32})
  expect(data.fear?.via).toBeUndefined()
})

it('CNN取得失敗時に公開参照先を使い、古い値や形式変更で保存値を戻さない', async () => {
  const data = start()
  const published = {
    name:'Fear and Greed Index', source:'CNN', current:{rawScore:54.28,timestamp:'2026-12-16T20:12:00Z'},
    comparisons:[{label:'Previous close',score:49},{label:'1 week ago',score:37},
      {label:'1 month ago',score:11},{label:'1 year ago',score:58}],
  }
  const page = (snapshot: typeof published) => {
    const row = '2f:' + JSON.stringify(['$','$L42',null,{snapshot}]) + '\n'
    return '<script>self.__next_f.push(' + JSON.stringify([1,row]) + ')</script>'
  }
  const get = (html: string) => async (url: string) => {
    if (url === urls.fearReference) return html
    throw Error('offline')
  }
  await updateFear(data,get(page(published)),now)
  expect(data.fear).toEqual({score:54.28,week:37,month:11,year:58,previous:49,
    at:'2026-12-16T20:12:00.000Z',via:'financial-context'})
  expect(data.status.fear).toMatchObject({url:urls.fearReference,ok:true})
  await updateFear(data,get(page({...published,current:{...published.current,timestamp:'2026-12-15T20:12:00Z'}})),now)
  expect(data.fear?.at).toBe('2026-12-16T20:12:00.000Z')
  expect(data.status.fear.ok).toBe(false)
  await updateFear(data,get('<html>format replaced</html>'),now)
  expect(data.fear?.score).toBe(54.28)
})
