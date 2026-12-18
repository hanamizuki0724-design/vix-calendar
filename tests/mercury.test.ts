import { expect, it } from 'vitest'
import { mercuryRetrogrades } from '../src/mercury.ts'

// Astrodienst's apparent longitude stations converted from UT to JST.
it.each([
  ['2027-02-01', '2027-02-10', '02:36', '2027-03-03', '21:32'],
  ['2027-06-01', '2027-06-11', '03:15', '2027-07-05', '04:39'],
  ['2027-10-01', '2027-10-07', '23:37', '2027-10-28', '23:11'],
])('水星逆行の開始・終了日を日本時間で計算する (%s)', (month, first, firstTime, last, lastTime) => {
  const periods = mercuryRetrogrades(month)
  expect(periods).toHaveLength(1)
  const [{start,end}] = periods
  expect([start.date, end.date]).toEqual([first, last])
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  expect(Math.abs(minute(start.time) - minute(firstTime))).toBeLessThanOrEqual(5)
  expect(Math.abs(minute(end.time) - minute(lastTime))).toBeLessThanOrEqual(5)
})

it('月をまたぐ逆行の始まりと終わりを、両方の月で確認できる', () => {
  expect(mercuryRetrogrades('2027-01-01')).toEqual([])
  expect(mercuryRetrogrades('2027-03-01')).toEqual(mercuryRetrogrades('2027-02-01'))
})
