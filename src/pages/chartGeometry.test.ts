import { describe, expect, it } from 'vitest'
import { dateTickIndexes, incompleteDay, lineSegments, niceTicks } from './chartGeometry'

describe('daily chart geometry', () => {
  it('builds round ticks that cover the maximum', () => {
    expect(niceTicks(9383.8)).toEqual([0, 2500, 5000, 7500, 10000])
    expect(niceTicks(84.35)).toEqual([0, 25, 50, 75, 100])
    expect(niceTicks(1126)).toEqual([0, 500, 1000, 1500])
    expect(niceTicks(0.3)).toEqual([0, 0.1, 0.2, 0.3])
    expect(niceTicks(0)).toEqual([0, 1])
  })

  it('always labels the last date and respects the label limit', () => {
    expect(dateTickIndexes(14, 7)).toEqual([1, 3, 5, 7, 9, 11, 13])
    expect(dateTickIndexes(1, 7)).toEqual([0])
    expect(dateTickIndexes(0, 7)).toEqual([])
    expect(dateTickIndexes(342, 6).length).toBeLessThanOrEqual(6)
  })

  it('breaks the line on missing days', () => {
    expect(
      lineSegments([
        { date: 'a', value: 1 },
        { date: 'b', value: null },
        { date: 'c', value: 0 },
      ]),
    ).toEqual([[{ date: 'a', value: 1 }], [{ date: 'c', value: 0 }]])
  })

  it('recognises today as an incomplete day', () => {
    const now = new Date(2026, 11, 15, 12)
    expect(incompleteDay(['2026-12-14', '2026-12-15'], now)).toBe('2026-12-15')
    expect(incompleteDay(['2026-12-13', '2026-12-14'], now)).toBeNull()
  })
})
