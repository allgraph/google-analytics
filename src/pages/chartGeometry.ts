/** Геометрия и подписи дневного графика; вынесены из компонента, чтобы проверяться без DOM. */

export interface ChartPoint {
  date: string
  value: number
}

/** Круглые деления шкалы от нуля: шаг 1, 2, 2,5 или 5, умноженный на степень десяти. */
export function niceTicks(maxValue: number, intervals = 4): number[] {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return [0, 1]
  const rough = maxValue / intervals
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= rough * 0.9999) ?? 10) * power
  const count = Math.max(1, Math.ceil(maxValue / step - 1e-9))
  return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(12)))
}

/** Индексы дат для подписей оси: с равным шагом, последняя дата подписана всегда. */
export function dateTickIndexes(count: number, maxLabels: number): number[] {
  if (count <= 0) return []
  const step = Math.max(1, Math.ceil(count / Math.max(1, maxLabels)))
  const indexes: number[] = []
  for (let index = count - 1; index >= 0; index -= step) indexes.unshift(index)
  return indexes
}

/** Непрерывные отрезки линии: день без значения разрывает её, а не превращается в ноль. */
export function lineSegments(
  points: ReadonlyArray<{ date: string; value: number | null }>,
): ChartPoint[][] {
  const segments: ChartPoint[][] = []
  let current: ChartPoint[] = []
  for (const { date, value } of points) {
    if (value === null || !Number.isFinite(value)) {
      if (current.length) segments.push(current)
      current = []
    } else current.push({ date, value })
  }
  if (current.length) segments.push(current)
  return segments
}

/** Сегодняшняя дата, если она есть на графике: её данные ещё накапливаются. */
export function incompleteDay(dates: readonly string[], now = new Date()): string | null {
  const pad = (value: number) => String(value).padStart(2, '0')
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return dates.includes(today) ? today : null
}
