import { local, moveDay, moveMonth, TOKYO, zoned } from './domain.ts'
import { Body, Ecliptic, GeoVector } from './vendor/astronomy-engine.js'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
type Retrograde = { start: ReturnType<typeof local>; end: ReturnType<typeof local> }
const cache = new Map<string, Retrograde[]>()

function longitude(instant: number) {
  return Ecliptic(GeoVector(Body.Mercury, new Date(instant), true)).elon
}

function isRetrograde(instant: number) {
  const delta = longitude(instant + 30 * MINUTE) - longitude(instant - 30 * MINUTE)
  // Unwrap the change across 0°/360° before testing its direction.
  return (delta + 540) % 360 - 180 < 0
}

function station(left: number, right: number, wasRetrograde: boolean) {
  while (right - left > MINUTE) {
    const middle = Math.floor((left + right) / 2)
    if (isRetrograde(middle) === wasRetrograde) left = middle
    else right = middle
  }
  return local(new Date(Math.round((left + right) / (2 * MINUTE)) * MINUTE))
}

export function mercuryRetrogrades(date: string) {
  const first = moveMonth(date, 0)
  const cached = cache.get(first)
  if (cached) return cached
  const next = moveMonth(first, 1)

  // Scan beyond both month boundaries to recover the full start and end dates.
  const begin = +zoned(moveDay(first, -40), '00:00', TOKYO)
  const finish = +zoned(moveDay(next, 40), '00:00', TOKYO)
  const periods: Retrograde[] = []
  let retrograde = isRetrograde(begin)
  let start: Retrograde['start'] | undefined
  for (let instant = begin + DAY; instant <= finish; instant += DAY) {
    const current = isRetrograde(instant)
    if (current === retrograde) continue
    const crossing = station(instant - DAY, instant, retrograde)
    if (current) start = crossing
    else if (start && start.date < next && crossing.date >= first) {
      periods.push({start, end: crossing})
    }
    if (!current) start = undefined
    retrograde = current
  }
  cache.set(first, periods)
  return periods
}
