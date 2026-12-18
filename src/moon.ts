import { SearchMoonPhase } from './vendor/astronomy-engine.js'
import { days, local, moveMonth, TOKYO, zoned } from './domain.ts'

const phaseNames = [[0, '新月'], [180, '満月']] as const
type Phase = { name: typeof phaseNames[number][1]; time: string; symbol: string }
const cache = new Map<string, Map<string, Phase>>()

export function moonPhases(date: string) {
  const first = moveMonth(date, 0)
  const cached = cache.get(first)
  if (cached) return cached

  const end = moveMonth(first, 1)
  const monthStart = zoned(first, '00:00', TOKYO)
  const monthEnd = zoned(end, '00:00', TOKYO)
  const result = new Map<string, Phase>()
  for (const [angle, name] of phaseNames) {
    let phase = SearchMoonPhase(angle, monthStart, days(first, end))
    while (phase && +phase.date < +monthEnd) {
      const {date: day, time} = local(phase.date)
      result.set(day, {name, time, symbol: angle === 0 ? '🌑' : '🌕'})
      // Advance beyond the event so the next search cannot find the same instant.
      const nextStart = new Date(+phase.date + 60_000)
      const remainingDays = (+monthEnd - +nextStart) / 86_400_000
      phase = remainingDays >= 27 ? SearchMoonPhase(angle, nextStart, remainingDays) : null
    }
  }
  cache.set(first, result)
  return result
}
