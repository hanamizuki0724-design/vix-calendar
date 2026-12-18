import { expect, it } from 'vitest'
import { moonPhases } from '../src/moon.ts'

it('国立天文台の公表値と日本時間の日付が一致し、時刻が2分以内に収まる', () => {
  const samples = [
    ['2026-12-24', '満月', '10:28'],
    ['2027-01-08', '新月', '05:24'],
    ['2027-02-07', '新月', '00:56'],
    ['2027-07-19', '満月', '00:45'],
  ]
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  for (const [date, name, time] of samples) {
    const phase = moonPhases(date).get(date)
    expect(phase?.name).toBe(name)
    expect(Math.abs(minutes(phase?.time ?? '23:59') - minutes(time))).toBeLessThanOrEqual(2)
  }
})

it('同じ月に2度ある新月をどちらも表示する', () => {
  const september = moonPhases('2027-09-01')
  expect(september.get('2027-09-01')?.name).toBe('新月')
  expect(september.get('2027-09-30')?.name).toBe('新月')
})
