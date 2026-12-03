import { describe, expect, it } from 'vitest'
import { addAmounts, compareAmounts, divCeilWhole, divRoundCents, fitsAmount, fromCents, mulAmount, mulDivCeilWhole, signedCents, toCents } from '../src/modules/travel-master/money.ts'

describe('money', () => {
  it('formats with two decimals', () => {
    expect(fromCents(toCents('150000'))).toBe('150000.00')
    expect(addAmounts('0.10', '0.20', '1')).toBe('1.30')
  })
  it('divides by 3 and rounds up to a whole unit', () => {
    expect(divCeilWhole('100', 3)).toBe('34.00')
    expect(divCeilWhole('310000', 3)).toBe('103334.00')
    expect(divCeilWhole('90', 3)).toBe('30.00')
    expect(divCeilWhole('100.01', 1)).toBe('101.00')
  })
  it('multiplies by a whole count', () => {
    expect(mulAmount('280000', 4)).toBe('1120000.00')
    expect(() => mulAmount('1', 1.5)).toThrow(TypeError)
  })
  it('refuses what is not an amount', () => {
    for (const bad of ['-1', '1.234', '1e3', '', ' 1', '12345678901234']) expect(() => toCents(bad)).toThrow(TypeError)
  })
  it('compares', () => expect([compareAmounts('2', '10'), compareAmounts('10.00', '10'), compareAmounts('3', '2')]).toEqual([-1, 0, 1]))
  it('fuel: km × price ÷ km per litre, rounded up to a whole unit', () => {
    expect(mulDivCeilWhole('25000.00', 100, '7.00')).toBe('357143.00') // 357142.857…
    expect(mulDivCeilWhole('21000', 70, '7')).toBe('210000.00') // exact
    expect(mulDivCeilWhole('25000', 0, '7')).toBe('0.00')
    expect(() => mulDivCeilWhole('1', 1, '0')).toThrow(TypeError)
    expect(() => mulDivCeilWhole('1', -1, '7')).toThrow(TypeError)
    expect(() => mulDivCeilWhole('1', 1.5, '7')).toThrow(TypeError)
    expect(() => mulAmount('1', 1.5)).toThrow(TypeError)
  })
  it('reads signed and over-long amounts as cents', () => {
    expect(signedCents('-68.5')).toBe(-6850n)
    expect(signedCents('150000')).toBe(15000000n)
    expect(signedCents('99999999999999.99')).toBe(9999999999999999n)
    expect(() => signedCents('1.234')).toThrow(TypeError)
    expect(() => signedCents('--1')).toThrow(TypeError)
  })
  it('guards 13 digits', () => {
    expect(fitsAmount('9999999999999.99')).toBe(true)
    expect(fitsAmount(fromCents(10n ** 15n))).toBe(false)
    expect(fitsAmount('-1.00')).toBe(false)
  })
  it('converts at a cross rate, half-up to cents', () => {
    expect(divRoundCents('3500.00', '35.123456')).toBe('99.65') // 99.6485…
    expect(divRoundCents('100', '3')).toBe('33.33')
    expect(divRoundCents('0.05', '2')).toBe('0.03') // 0.025 → up
    expect(() => divRoundCents('1', '0')).toThrow(TypeError)
    expect(() => divRoundCents('1', '1.1234567')).toThrow(TypeError)
  })
})
