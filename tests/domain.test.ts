import { describe, expect, it } from 'vitest'
import { announced, days, expiration, local, mood, moveMonth, nextExpirations, NY, zoned } from '../src/domain.ts'
import { describe as rate } from '../src/indicators.ts'

describe('日本時間とVIX満期', () => {
  it('公表8日と休場日を再現する', () => {
    expect(announced.map(d => expiration(d))).toEqual(announced)
    expect(expiration('2027-05-01')).toBe('2027-05-18')
    expect(expiration('2025-03-01')).toBe('2025-03-18')
  })
  it('満期当日を含めて直近2件に切り替える', () => {
    expect(nextExpirations('2027-01-20').map(e => e.date)).toEqual(announced.slice(0,2))
    expect(nextExpirations('2027-01-21').map(e => e.date)).toEqual(announced.slice(1,3))
    expect(nextExpirations('2027-08-19').every(e => !e.official)).toBe(true)
    expect(nextExpirations('2027-12-31')[0].date).toMatch(/^2028-01-/)
    expect(moveMonth('2027-12-31', 1)).toBe('2028-01-01')
    expect(days('2027-12-31','2028-01-01')).toBe(1)
  })
  it('夏時間と冬時間に応じて翌日に変換する', () => {
    expect(local(zoned('2027-01-27','14:00',NY))).toMatchObject({date:'2027-01-28',time:'04:00'})
    expect(local(zoned('2027-03-17','14:00',NY))).toMatchObject({date:'2027-03-18',time:'03:00'})
    expect(() => zoned('2027-03-14','02:30',NY)).toThrow()
    expect(local(zoned('2027-11-07','02:30',NY))).toMatchObject({date:'2027-11-07',time:'16:30'})
  })
})
it.each([[24,'極度の恐怖'],[25,'恐怖'],[44,'恐怖'],[45,'中立'],[55,'中立'],[56,'強欲'],[75,'強欲'],[76,'極度の強欲']] as const)('Fear & Greed %s', (value, expected) => {
  expect(mood(value)).toBe(expected)
})
it('議事要旨を区別し、同時発表では最も高い星を使う', () => {
  expect(rate('FOMC議事要旨(1月会合)').stars).toBe(3)
  expect(rate('FOMC 政策金利の発表').stars).toBe(5)
  expect(rate('米GDP速報・PCE物価').stars).toBe(4)
  expect(rate('ISM製造業・米CPI').stars).toBe(5)
  expect(rate('ISM非製造業').parts[0].label).toBe('ISM非製造業')
})
