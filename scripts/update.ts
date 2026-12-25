import { pathToFileURL } from 'node:url'
import { local, moveDay, NY } from '../src/domain.ts'
import type { Data, Event, Speech, Status } from '../src/domain.ts'
import { calendars, parseClose, parseFear, parseFearReference, parseSpeechArticle, parseSpeeches, urls } from './sources.ts'
import { createReader } from './network.ts'
import { checkWarning, lineCredentials, morning, redact, reserve, safeLog, speechMessage, summarize } from './notifications.ts'
import type { Ledger, Message } from './notifications.ts'
import { feedPath, linePath, read, snapshotPath, write } from './storage.ts'

type Reader = (url: string) => Promise<string>
type FeedSource = 'fedSpeech'|'bojSpeech'
type Feeds = {feeds: Partial<Record<FeedSource, Speech[]>>; status: Record<string,Status>; seen: Record<string,string>}
type StatusMap = Record<string,Status>
const windowDays = 93
const family = (event: Event) => event.name.replace(/\s*[（(].*$/, '').replace(/^(米GDP)(速報|改定|確報)$/, '$1')
  .replace(/^米CPI.*$/, '米CPI').replace(/^米PPI.*$/, '米PPI')

export function mergeEvents(previous: Event[], current: Event[], source: string, today: string) {
  const end = moveDay(today, windowDays)
  const inWindow = (e: Event) => e.date >= today && e.date <= end
  const existing = previous.filter(e => e.source === source && inWindow(e))
  const incoming = [...new Map(current.filter(inWindow).map(e => [e.date + '/' + e.time + '/' + e.name,e])).values()]
  if (!incoming.length) throw Error('更新対象期間に予定なし')
  const represented = new Set(incoming.map(family))
  const counts = new Map<string, number>()
  for (const e of existing) counts.set(family(e), (counts.get(family(e)) ?? 0) + 1)
  for (const [name, n] of counts) {
    if (!represented.has(name)) continue
    if (incoming.filter(e => family(e) === name).length < Math.ceil(n * 0.75)) throw Error('予定件数が減少')
  }
  // For partially published schedules, preserve every family absent from the feed.
  // An unchanged date/time keeps the more descriptive seed wording.
  const replacement = incoming.map(e => existing.find(old => family(old) === family(e) && old.date === e.date && old.time === e.time) ?? e)
  const absent = existing.filter(e => !represented.has(family(e)))
  const dateLimit = moveDay(today, -365)
  const events = [...previous.filter(e => e.date >= dateLimit && (e.source !== source || !inWindow(e))), ...absent, ...replacement]
    .sort((a,b) => (a.date + (a.time ?? '12:00') + a.name).localeCompare(b.date + (b.time ?? '12:00') + b.name))
  return { events, partial:absent.length > 0 }
}

async function attempt(status: StatusMap, key: string, url: string, now: Date, action: () => Promise<void>) {
  const old = status[key]
  const stamp = now.toISOString()
  try {
    await action()
    status[key] = {url, checkedAt:stamp, succeededAt:stamp, ok:true}
    return true
  } catch {
    status[key] = {url, checkedAt:stamp, succeededAt:old?.succeededAt, ok:false}
    console.log('取得または検証に失敗しました。前回値を保持します。 ' + key)
    return false
  }
}

export async function updateFear(data: Data, get: Reader, now: Date) {
  const prior = data.fear
  const oldStatus = data.status.fear
  const validTime = (at: string) => {
    if (Date.parse(at) > +now + 60_000) throw Error('時刻が範囲外')
  }
  const direct = await attempt(data.status, 'fear', urls.fear, now, async () => {
    const next = parseFear(await get(urls.fear))
    validTime(next.at)
    // The original reference value only had minute precision.
    const older = prior?.via && prior.previous === null
      ? local(new Date(next.at), NY).date < local(new Date(prior.at), NY).date
      : prior && Date.parse(next.at) < Date.parse(prior.at)
    if (older) throw Error('時刻が範囲外')
    data.fear = {...next, previous:prior?.at === next.at ? prior.previous : prior?.score ?? null}
  })
  if (!direct) await attempt(data.status, 'fear', urls.fearReference, now, async () => {
    const next = parseFearReference(await get(urls.fearReference))
    validTime(next.at)
    if (prior && (Date.parse(next.at) < Date.parse(prior.at) || Date.parse(next.at) === Date.parse(prior.at) && !prior.via))
      throw Error('時刻が範囲外')
    data.fear = next
  })
  if (oldStatus?.ok === data.status.fear.ok && oldStatus?.url === data.status.fear.url &&
      JSON.stringify(prior) === JSON.stringify(data.fear)) data.status.fear = oldStatus
}

export async function updateMarket(data: Data, get: Reader, now: Date) {
  const date = local(now).date
  await updateFear(data,get,now)
  const close = async (url: string, fred: boolean) => {
    const candidate = parseClose(await get(url), fred)
    if (candidate.date > date || data.vix && candidate.date < data.vix.date) throw Error('取引日が範囲外')
    if (!fred && candidate.date < moveDay(date, -5)) throw Error('Cboeの終値が古い')
    data.vix = candidate
  }
  const ok = await attempt(data.status, 'vix', urls.cboe, now, () => close(urls.cboe, false))
  if (!ok) await attempt(data.status, 'vix', urls.fred, now, () => close(urls.fred, true))
}

export async function updateCalendar(data: Data, get: Reader, now: Date) {
  const today = local(now).date
  for (const [raw, parse] of Object.entries(calendars)) {
    const key = raw as keyof typeof calendars
    let partial = false
    const ok = await attempt(data.status, key, urls[key], now, async () => {
      const events = parse(await get(urls[key]))
      if (key === 'bea' && today.slice(0,4) !== moveDay(today,windowDays).slice(0,4)) {
        try {
          const next = parse(await get(urls.bea + '/next-year'))
          if (!next.some(e => e.date.startsWith(moveDay(today,windowDays).slice(0,4)))) throw Error()
          events.push(...next)
        } catch { partial = true }
      }
      const result = mergeEvents(data.events, events, key, today)
      data.events = result.events
      partial ||= result.partial
    })
    if (ok && partial) data.status[key].ok = false
  }
}

async function updateSpeeches(state: Feeds, get: Reader, now: Date) {
  const fresh: Speech[] = []
  for (const source of ['fedSpeech','bojSpeech'] as const) {
    await attempt(state.status, source, urls[source], now, async () => {
      const items = parseSpeeches(await get(urls[source]), source)
        .filter(item => Date.parse(item.at) <= +now + 300_000)
      const old = state.feeds[source]
      if (items.length < Math.ceil((old?.length ?? 0) / 2)) throw Error('発言件数が減少')
      const seen = new Set(Object.keys(state.seen))
      const unique = [...new Map(items.map(item => [item.id,item])).values()]
      for (const item of unique) {
        if (old && !seen.has(item.id) && Date.parse(item.at) > +now - 7 * 86400_000) fresh.push(item)
        state.seen[item.id] = now.toISOString()
      }
      state.feeds[source] = unique
    })
  }
  for (const [id, at] of Object.entries(state.seen)) {
    if (Date.parse(at) < +now - 45 * 86400_000) delete state.seen[id]
  }
  return fresh
}

export async function main(mode: string, now = new Date(), get = createReader(), env = process.env) {
  if (!['fear','market','calendar','speeches','all'].includes(mode)) throw Error('fear、market、calendar、speeches、all のいずれかを指定してください')
  const data = await read<Data>(snapshotPath)
  if (mode === 'fear') {
    await updateFear(data,get,now)
    await write(snapshotPath,data)
    return
  }
  const ledger = await read<Ledger>(linePath)
  const feeds = await read<Feeds>(feedPath)
  const messages: Message[] = []
  const canSend = Boolean(lineCredentials(env))
  if (mode === 'calendar' || mode === 'all') await updateCalendar(data,get,now)
  if (mode === 'market' || mode === 'all') {
    const {lower, upper} = await read<{lower:number;upper:number}>('config/notifications.json')
    if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower <= 0 || lower >= upper || upper > 500) {
      throw Error('VIXの上限・下限設定が不正です')
    }
    await updateMarket(data,get,now)
    messages.push(morning(data,local(now).date))
    const warn = checkWarning(data,ledger,lower,upper)
    if (warn) messages.push(warn)
  }
  if (mode === 'speeches' || mode === 'all') {
    const fresh = await updateSpeeches(feeds,get,now)
    if (fresh.length) {
      const summaries: Record<string,string> = {}
      if (canSend && env.OPENAI_API_KEY && env.OPENAI_MODEL && Object.values(ledger.messages).filter(x => x.month === local(now).date.slice(0,7)).length < 180) {
        for (const item of fresh.slice(0, 8)) {
          let text = item.text
          const address = new URL(item.url)
          if (address.pathname.endsWith('.htm') || address.pathname.endsWith('.html')) {
            const source = address.host === new URL(urls.fedSpeech).host ? 'fedSpeech' : 'bojSpeech'
            try { text = parseSpeechArticle(await get(item.url),source) || text } catch { /* Keep RSS excerpt. */ }
          }
          summaries[item.id] = await summarize({...item,text},env)
        }
      }
      messages.push(speechMessage(fresh,summaries))
    }
  }
  for (const message of messages) {
    if (canSend) {
      if (!reserve(ledger,{...message,text:redact(message.text,env)},now)) console.log('送信済み、予約済み、または月の上限のため通知を見送りました。')
    } else safeLog('LINE送信予定の文面\n' + message.text, env)
  }
  await write(snapshotPath,data)
  await write(feedPath,feeds)
  await write(linePath,ledger)
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv[2] ?? 'all')
}
