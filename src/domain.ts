export const TOKYO = 'Asia/Tokyo'
export const NY = 'America/New_York'
const DAY = 86_400_000
export const iso = (date: Date) => date.toISOString().slice(0, 10)
export const dateAt = (date: string) => new Date(date + 'T00:00:00Z')
export const validDate = (date: unknown): date is string =>
  typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(+dateAt(date)) && iso(dateAt(date)) === date
export const moveDay = (date: string, n: number) => iso(new Date(+dateAt(date) + n * DAY))
export const days = (from: string, to: string) => (+dateAt(to) - +dateAt(from)) / DAY
export const moveMonth = (date: string, n: number) => {
  const d = dateAt(date.slice(0, 7) + '-01')
  d.setUTCMonth(d.getUTCMonth() + n)
  return iso(d)
}

const formatters = new Map<string, Intl.DateTimeFormat>()
export function local(date: Date, zone = TOKYO) {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    formatters.set(zone, f)
  }
  const p = Object.fromEntries(f.formatToParts(date).map(({type, value}) => [type, value]))
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute, second: p.second }
}

export function zoned(date: string, time: string, zone: string) {
  if (!validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) throw Error('日時の形式が不正')
  const target = +new Date(date + 'T' + (time.length === 5 ? time + ':00' : time) + 'Z')
  let guess = target
  for (let i = 0; i < 4; i++) {
    const p = local(new Date(guess), zone)
    const delta = target - +new Date(p.date + 'T' + p.time + ':' + p.second + 'Z')
    if (!delta) return new Date(guess)
    guess += delta
  }
  throw Error('タイムゾーンに存在しない時刻')
}

const weekday = (d: string) => dateAt(d).getUTCDay()
const nth = (m: string, day: number, n: number) => moveDay(m, (day - weekday(m) + 7) % 7 + (n - 1) * 7)
const observed = (d: string) => moveDay(d, weekday(d) === 6 ? -1 : weekday(d) === 0 ? 1 : 0)
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - c % 4) % 7
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114
  return [y, Math.floor(n / 31), n % 31 + 1].map(x => String(x).padStart(2, '0')).join('-')
}

function session(d: string) {
  const y = Number(d.slice(0, 4))
  const holidays = [
    weekday(y + '-01-01') === 6 ? y + '-01-01' : observed(y + '-01-01'),
    nth(y + '-01-01', 1, 3), nth(y + '-02-01', 1, 3), moveDay(easter(y), -2),
    moveDay(nth(y + '-05-01', 1, 5), nth(y + '-05-01', 1, 5).slice(5, 7) === '05' ? 0 : -7),
    observed(y + '-06-19'), observed(y + '-07-04'), nth(y + '-09-01', 1, 1),
    nth(y + '-11-01', 4, 4), observed(y + '-12-25'),
  ]
  return weekday(d) > 0 && weekday(d) < 6 && !holidays.includes(d)
}
export const announced = ['2027-01-20','2027-02-17','2027-03-17','2027-04-21','2027-05-18','2027-06-16','2027-07-21','2027-08-18']
export function expiration(month: string) {
  const friday = nth(moveMonth(month, 1), 5, 3)
  let d = moveDay(friday, -30)
  if (!session(friday) || !session(d)) {
    do d = moveDay(d, -1)
    while (!session(d))
  }
  return d
}
export function nextExpirations(today: string) {
  const months = Array.from({length: 3}, (_, i) => moveMonth(today, i))
  return months.map(month => announced.find(d => d.startsWith(month.slice(0, 7))) ?? expiration(month))
    .filter(d => d >= today).slice(0, 2)
    .map(date => ({date, official: announced.includes(date)}))
}

export const mood = (value: number) => {
  const score = Math.round(value)
  return score < 25 ? '極度の恐怖' : score < 45 ? '恐怖' : score < 56 ? '中立' : score < 76 ? '強欲' : '極度の強欲'
}
export type Event = { date: string; time: string | null; name: string; source: string }
export type Fear = { score: number; week: number; month: number; year: number; at: string; previous: number | null; via?: 'financial-context' }
export type Close = { date: string; close: number; previous: number | null }
export type Speech = { id: string; title: string; speaker: string; at: string; url: string; text: string }
export type Status = { url: string; checkedAt: string; succeededAt?: string; ok: boolean }
export type Data = {
  events: Event[]; seedChecked: string; fear: Fear | null; vix: Close | null;
  status: Record<string, Status>; speeches: Record<string, Speech[]>;
}
export const timeLabel = (time: string | null) => time ?? '昼ごろ'
export const dateLabel = (date: string) => {
  const d = dateAt(date)
  return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日（' + '日月火水木金土'[d.getUTCDay()] + '）'
}
export const countdown = (from: string, to: string) => {
  const n = days(from, to)
  return n < 0 ? Math.abs(n) + '日前' : 'あと' + n + '日'
}
export function upcoming(events: Event[], now: Date) {
  const {date, time} = local(now)
  return events.filter(e => e.date > date || e.date === date && (!e.time || e.time >= time))
    .sort((a, b) => (a.date + (a.time ?? '12:00')).localeCompare(b.date + (b.time ?? '12:00')))
}
