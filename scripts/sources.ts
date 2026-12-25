import { load } from 'cheerio'
import { local, NY, validDate, zoned } from '../src/domain.ts'
import type { Close, Event, Fear, Speech } from '../src/domain.ts'

export const urls = {
  fear: 'https://production.dataviz.cnn.io/index/fearandgreed/graphdata/',
  fearReference: 'https://fcontext.com/en/fear-and-greed',
  cboe: 'https://cdn-api.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv',
  fred: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=VIXCLS',
  bls: 'https://www.bls.gov/schedule/news_release/bls.ics',
  bea: 'https://www.bea.gov/news/schedule',
  fed: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
  boj: 'https://www.boj.or.jp/mopo/mpmsche_minu/index.htm',
  census: 'https://www.census.gov/economic-indicators/calendar-listview.html',
  ism: 'https://www.ismworld.org/supply-management-news-and-reports/reports/rob-report-calendar',
  fedSpeech: 'https://www.federalreserve.gov/feeds/speeches.xml',
  bojSpeech: 'https://www.boj.or.jp/rss/whatsnew.xml',
}
function requireValue(condition: unknown): asserts condition {
  if (!condition) throw Error('取得元のデータ形式または値を確認できません')
}
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const pad = (n: string | number) => String(n).padStart(2, '0')
const stamp = (value: unknown) => {
  requireValue(typeof value === 'string' && value.trim() && Number.isFinite(Date.parse(value)))
  return new Date(value).toISOString()
}
const obj = (value: unknown): Record<string, unknown> => {
  requireValue(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
function fearScore(value: unknown) {
  requireValue(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100)
  return value
}
export function parseFear(body: string): Omit<Fear, 'previous'> {
  const index = obj(obj(JSON.parse(body)).fear_and_greed)
  return { score: fearScore(index.score), week: fearScore(index.previous_1_week),
    month: fearScore(index.previous_1_month), year: fearScore(index.previous_1_year), at: stamp(index.timestamp) }
}
export function parseFearReference(body: string): Fear {
  // Read the public page's serialized data without running its scripts.
  const payload = [...body.matchAll(/<script>self\.__next_f\.push\(([^<]*?)\)<\/script>/g)]
    .map(([, entry]) => JSON.parse(entry) as [number, unknown])
    .filter(([type, value]) => type === 1 && typeof value === 'string')
    .map(([, value]) => value).join('')
  const row = payload.split('\n').find(line => /^[\da-f]+:\[/.test(line) &&
    line.includes('"snapshot":{"name":"Fear and Greed Index"'))
  requireValue(row)
  const [, , , props] = JSON.parse(row.slice(row.indexOf(':') + 1)) as unknown[]
  const snapshot = obj(obj(props).snapshot)
  const current = obj(snapshot.current)
  requireValue(snapshot.source === 'CNN' && Array.isArray(snapshot.comparisons))
  const comparisons = new Map(snapshot.comparisons.map(value => {
    const item = obj(value)
    return [item.label, item.score]
  }))
  return {score: fearScore(current.rawScore), at: stamp(current.timestamp), via: 'financial-context',
    previous: fearScore(comparisons.get('Previous close')), week: fearScore(comparisons.get('1 week ago')),
    month: fearScore(comparisons.get('1 month ago')), year: fearScore(comparisons.get('1 year ago'))}
}
export function parseClose(body: string, fred: boolean): Close {
  const [header, ...rows] = body.trim().replace(/^\uFEFF/, '').split(/\r?\n/)
  const cols = header.split(',').map(x => x.trim().toUpperCase())
  requireValue(fred ? /^(DATE|OBSERVATION_DATE),VIXCLS$/.test(cols.join(',')) : cols.join(',') === 'DATE,OPEN,HIGH,LOW,CLOSE')
  const result = new Map<string, number>()
  for (const row of rows) {
    const columns = row.split(',')
    const [raw] = columns
    const value = columns[fred ? 1 : 4]?.trim()
    requireValue(columns.length === cols.length && raw)
    if (fred && (value === '' || value === '.')) continue
    const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    const date = m && !fred ? m[3] + '-' + pad(m[1]) + '-' + pad(m[2]) : raw
    const close = Number(value)
    requireValue(validDate(date) && /^\d+(\.\d+)?$/.test(value) && close > 0 && close <= 500 && !result.has(date))
    result.set(date, close)
  }
  const [date, previousDate] = [...result.keys()].sort().reverse()
  requireValue(date && previousDate)
  return { date, close: result.get(date)!, previous: result.get(previousDate) ?? null }
}
const monthNames = 'January February March April May June July August September October November December'.split(' ')
function monthNumber(value: string) {
  const n = monthNames.findIndex(m => m.toLowerCase() === value.toLowerCase() ||
    m.slice(0, 3).toLowerCase() === value.toLowerCase())
  requireValue(n >= 0)
  return pad(n + 1)
}
function calendarDate(year: string, month: string, day: string) {
  const date = year + '-' + monthNumber(month) + '-' + pad(day)
  requireValue(validDate(date))
  return date
}
function etEvent(source: string, name: string, date: string, time: string): Event {
  const jp = local(zoned(date, time, NY))
  return { source, name, date: jp.date, time: jp.time }
}
function twelveHour(h: string, m: string, period: string) {
  requireValue(Number(h) >= 1 && Number(h) <= 12)
  return pad(Number(h) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0)) + ':' + m
}

export function parseBls(body: string): Event[] {
  const unfolded = body.replace(/\r?\n[ \t]/g, '')
  requireValue(unfolded.includes('BEGIN:VCALENDAR') && unfolded.includes('END:VCALENDAR'))
  const events: Event[] = []
  const labels = [
    [/Employment Situation/i, '米雇用統計'], [/Consumer Price Index/i, '米CPI'],
    [/Producer Price Index/i, '米PPI'], [/Job Openings and Labor Turnover|JOLTS/i, '米JOLTS求人件数'],
  ] as const
  for (const item of unfolded.matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)\r?\nEND:VEVENT/g)) {
    const title = item[1].match(/^SUMMARY(?:;[^:\r\n]*)?:(.+)$/m)?.[1] ?? ''
    const label = labels.find(([rx]) => rx.test(title))?.[1]
    if (!label) continue
    const dateMatch = item[1].match(/^DTSTART(?:;TZID="?([^"\r\n:;]+)"?)?:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)\r?$/m)
    requireValue(dateMatch)
    const [, zone, y, m, d, hh, mm, ss, z] = dateMatch
    requireValue(z ? !zone : !zone || /^(America\/New_York|US[\/-]Eastern|Eastern Standard Time)$/i.test(zone))
    const instant = zoned(y + '-' + m + '-' + d, hh + ':' + mm + ':' + ss, z ? 'UTC' : NY)
    const jp = local(instant)
    events.push({ source:'bls', name:label, date:jp.date, time:jp.time })
  }
  return nonempty(events)
}

function nonempty<T>(items: T[]): T[] {
  requireValue(items.length > 0)
  return items
}

export function parseBea(body: string): Event[] {
  const $ = load(body)
  const events: Event[] = []
  for (const tr of $('tr').toArray()) {
    const cells = $(tr).children('td').toArray().map(c => clean($(c).text()))
    const title = cells.at(-1) ?? ''
    const label = /^Personal Income and Outlays\b/i.test(title) ? '米PCE物価' :
      /^(?:Gross Domestic Product|GDP)\b/i.test(title) ?
        '米GDP' + (/advance/i.test(title) ? '速報' : /second estimate/i.test(title) ? '改定' : /third estimate/i.test(title) ? '確報' : '') : ''
    if (!label) continue
    const yearHeader = $(tr).closest('table').find('th,caption').toArray().map(x => clean($(x).text())).join(' ')
    const start = cells[0].match(/^([A-Za-z]+) (\d{1,2})(?:,? (20\d{2}))? (\d{1,2}):(\d{2}) (AM|PM)$/i)
    const year = start?.[3] ?? yearHeader.match(/\b(20\d{2})\b/)?.[1]
    requireValue(start && year)
    events.push(etEvent('bea', label, calendarDate(year, start[1], start[2]), twelveHour(start[4], start[5], start[6])))
  }
  return nonempty(events)
}

export function parseCensus(body: string): Event[] {
  const $ = load(body)
  const events: Event[] = []
  for (const tr of $('tr').toArray()) {
    const cells = $(tr).children('td,th').toArray().map(c => clean($(c).text()))
    if (!/^Advance Monthly Sales for Retail and Food Services\b/i.test(cells[0] ?? '')) continue
    const d = cells[1]?.match(/^([A-Za-z]+) (\d{1,2}), (20\d{2})$/)
    const t = cells[2]?.match(/^(\d{1,2}):(\d{2}) (AM|PM)$/i)
    requireValue(d && t)
    events.push(etEvent('census','米小売売上高',calendarDate(d[3],d[1],d[2]),twelveHour(t[1],t[2],t[3])))
  }
  return nonempty(events)
}

export function parseBoj(body: string): Event[] {
  const $ = load(body)
  const events: Event[] = []
  for (const table of $('table').toArray()) {
    const heading = clean($(table).find('caption').text()) || clean($(table).prevAll('h2,h3,h4').first().text())
    const year = heading.match(/(20\d{2})年/)?.[1]
    if (!year || !$(table).text().includes('開催日および結果')) continue
    for (const row of $(table).find('tr').toArray()) {
      const text = clean($(row).children('td,th[scope="row"]').first().text())
      const m = text.match(/^(\d{1,2})月\s*(\d{1,2})日(?:\s*[（(][^）)]+[）)])?(?:\s*[・、～〜-]\s*(?:(\d{1,2})月)?\s*(\d{1,2})日)?/)
      if (!m) continue
      const date = year + '-' + pad(m[3] ?? m[1]) + '-' + pad(m[4] ?? m[2])
      requireValue(validDate(date))
      events.push({source:'boj', name:'日銀 金融政策決定会合の結果', date, time:null})
    }
  }
  return nonempty(events)
}

export function parseIsm(body: string): Event[] {
  const $ = load(body)
  const events: Event[] = []
  requireValue(/10:00\s*a\.m\./i.test($.text()))
  for (const table of $('table').toArray()) {
    const heading = $(table).prevAll('h2,h3,h4').first()
    const title = clean(heading.text() || $(table).closest('div').prevAll('h2,h3,h4').first().text() || $(table).find('caption').text())
    const year = title.match(/\b(20\d{2})\b/)?.[1]
    if (!year || !/Manufacturing PMI[\s\S]*Services PMI/i.test($(table).text())) continue
    for (const row of $(table).find('tr').toArray()) {
      const cells = $(row).children('td,th').toArray().map(c => clean($(c).text()))
      if (!monthNames.includes(cells[0])) continue
      for (const [i, label] of [[1,'ISM製造業景況指数'],[2,'ISM非製造業景況指数']] as const) {
        const d = cells[i]?.match(/^[A-Za-z]+,\s+([A-Za-z]+)\.?\s+(\d{1,2})\*?$/)
        requireValue(d)
        events.push(etEvent('ism', label, calendarDate(year,d[1],d[2]), '10:00'))
      }
    }
  }
  return nonempty(events)
}

export function parseFed(body: string): Event[] {
  const $ = load(body)
  const events: Event[] = []
  let year: string | undefined
  for (const elem of $('h3,h4,.fomc-meeting').toArray()) {
    const text = clean($(elem).text())
    const heading = text.match(/^(20\d{2}) FOMC Meetings$/i)
    if (heading) { year = heading[1]; continue }
    if (!year || !$(elem).hasClass('fomc-meeting')) continue
    const month = clean($(elem).find('.fomc-meeting__month').text())
    const day = clean($(elem).find('.fomc-meeting__date').text()).match(/^(?:\d{1,2}[-–]\s*)?(\d{1,2})\s*\*?$/)
    const dateMonth = month.split(/\s*[/–-]\s*/).at(-1)!
    // Ignore unscheduled historical meetings and accept only recognized calendar rows.
    if (!day || !monthNames.some(m => m === dateMonth || m.slice(0,3) === dateMonth)) continue
    if (!/unscheduled|monetary policy strategy meeting/i.test(text)) events.push(etEvent('fed','FOMC 政策金利の発表',calendarDate(year,dateMonth,day[1]),'14:00'))
    const release = text.match(/\b(?:Released|Release date:?|To be released)\s+([A-Za-z]+)\.?\s+(\d{1,2}),\s*(20\d{2})/i)
    if (release) events.push(etEvent('fed','FOMC議事要旨',calendarDate(release[3],release[1],release[2]),'14:00'))
  }
  return nonempty(events)
}

export function parseSpeechArticle(body: string, source: 'fedSpeech' | 'bojSpeech') {
  const $ = load(body)
  const container = source === 'fedSpeech' ?
    $('#article, main article').first() : $('#content, main').first()
  container.find('script, style, nav, footer, .share, .breadcrumb').remove()
  const parts = container.find('p').toArray().map(node => clean($(node).text())).filter(text => text.length >= 45)
  return parts.join('\n').slice(0, 6000)
}

const plain = (html: string) => clean(load(html, {}, false).root().text())
export function parseSpeeches(body: string, source: 'fedSpeech' | 'bojSpeech'): Speech[] {
  const $ = load(body, {xml: true})
  const items = $('item').toArray()
  requireValue($('rss > channel, rdf\\:RDF').length && items.length)
  const speeches: Speech[] = []
  for (const item of items) {
    const title = plain($(item).children('title').text())
    requireValue(title && title.length <= 400)
    if (source === 'bojSpeech' && !/講演|記者会見|挨拶|あいさつ/.test(title)) continue
    // Only posts which explicitly identify the role in the title are selected.
    const role = title.match(/副総裁|総裁|審議委員/)
    if (source === 'bojSpeech' && !role) continue
    const metadata = clean($(item).children().filter((_, node) => /^(?:dc:creator|author)$/i.test(node.tagName)).text())
    const speaker = source === 'bojSpeech' ?
      (title.match(/[\p{Script=Han}]{1,10}(?:副総裁|総裁|審議委員)/u)?.[0] ?? role![0]) :
      (metadata || title.match(/^(?:Speech by\s+)?((?:Chair(?:man)?|Vice Chair|Governor|President)\s+[^,:–—]+)(?:[:,–—]|\s+on\s)/i)?.[1] ||
        title.match(/^(?:Speech by\s+)?([^,:–—]{2,70})(?:[:,–—])/i)?.[1] || 'FRB（発言者は原文を参照）')
    const url = new URL($(item).children('link').text().trim(), urls[source])
    if (source === 'bojSpeech' && url.protocol === 'http:' && url.host === new URL(urls[source]).host) url.protocol = 'https:'
    requireValue(url.protocol === 'https:' && !url.username && !url.password &&
      url.host === new URL(urls[source]).host)
    const rawDate = $(item).children().filter((_, node) => /^(?:pubdate|dc:date)$/i.test(node.tagName)).first().text()
    const at = stamp(rawDate)
    const text = plain($(item).children('description').text()).slice(0, 4000)
    speeches.push({id:url.href, url:url.href, title, speaker: speaker.slice(0,150), at, text})
  }
  return speeches
}

export const calendars = { bls: parseBls, bea: parseBea, fed: parseFed, boj: parseBoj, census: parseCensus, ism: parseIsm }
