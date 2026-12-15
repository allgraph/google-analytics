import { Empty } from 'antd'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatMoney, formatMoneyCompact, formatNumber } from '../lib/format'
import { formatDashboardDay, type DashboardChartSeries } from './dashboard'
import {
  dateTickIndexes,
  incompleteDay,
  lineSegments,
  niceTicks,
  type ChartPoint,
} from './chartGeometry'
import styles from './DailyChart.module.css'

const HEIGHT = 230
const PLOT = { left: 66, right: 16, top: 12, bottom: 28 }

function chartValue(value: number | null | undefined, currency?: string): string {
  if (value === null || value === undefined) return '—'
  return currency ? formatMoney({ amount: String(value), currency }) : formatNumber(value)
}

function summaryValue(value: number | null, currency?: string): string {
  if (value === null) return '—'
  return currency ? formatMoneyCompact({ amount: String(value), currency }) : formatNumber(value)
}

/** Ширина контейнера: график рисуется в реальных пикселях, и подписи не растягиваются. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(560)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export interface DailyChartProps {
  title: string
  hint: string
  /** Что означает число в заголовке: сумма за период или средняя величина. */
  summaryLabel: string
  series: DashboardChartSeries[]
}

export function DailyChart({ title, hint, summaryLabel, series }: DailyChartProps) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const titleId = useId()

  const dates = [
    ...new Set(series.flatMap((item) => item.points.map((point) => point.date))),
  ].sort()
  const values = series.flatMap((item) =>
    item.points.flatMap((point) => (point.value === null ? [] : [point.value])),
  )
  const hasData = dates.length > 0 && values.length > 0

  const ticks = niceTicks(Math.max(0, ...values))
  const scaleMax = ticks[ticks.length - 1]
  const plotWidth = Math.max(1, width - PLOT.left - PLOT.right)
  const plotHeight = HEIGHT - PLOT.top - PLOT.bottom
  const baseline = PLOT.top + plotHeight
  const xAt = (index: number) =>
    PLOT.left + (dates.length <= 1 ? plotWidth / 2 : (index / (dates.length - 1)) * plotWidth)
  const dateIndex = new Map(dates.map((date, index) => [date, index]))
  const x = (date: string) => xAt(dateIndex.get(date) ?? 0)
  const y = (value: number) => baseline - (value / scaleMax) * plotHeight
  const path = (points: readonly ChartPoint[]) =>
    points.map((point) => `${x(point.date)},${y(point.value)}`).join(' ')

  const currencies = new Set(series.map((item) => item.currency ?? ''))
  const axisCurrency = currencies.size === 1 ? series[0]?.currency : undefined
  const unfinished = incompleteDay(dates)
  const single = series.length === 1
  const activeIndex = active !== null && active < dates.length ? active : null
  const activeDate = activeIndex === null ? null : dates[activeIndex]

  const handlePointer = (event: PointerEvent<HTMLDivElement>) => {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - PLOT.left
    const index = Math.round((offset / plotWidth) * (dates.length - 1))
    setActive(Math.min(dates.length - 1, Math.max(0, index)))
  }
  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') return setActive(null)
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    event.preventDefault()
    setActive((current) =>
      Math.min(dates.length - 1, Math.max(0, (current ?? dates.length - 1) + step)),
    )
  }

  return (
    <article className={styles.card} aria-labelledby={titleId}>
      <header className={styles.header}>
        <div>
          <h3 id={titleId}>{title}</h3>
          <p>{hint}</p>
        </div>
        {single && hasData ? (
          <div className={styles.summary}>
            <strong>{summaryValue(series[0].total, series[0].currency)}</strong>
            <span>{summaryLabel}</span>
          </div>
        ) : null}
      </header>

      {!single && hasData ? (
        <ul className={styles.legend} aria-label={`Линии графика, ${summaryLabel}`}>
          {series.map((item) => (
            <li key={item.id} title={item.label}>
              <LineKey item={item} />
              <span>{item.label}</span>
              <b>{summaryValue(item.total, item.currency)}</b>
            </li>
          ))}
        </ul>
      ) : null}

      <div ref={ref}>
        {!hasData ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Нет данных" />
        ) : (
          <div
            className={styles.plot}
            role="group"
            aria-label={`${title}. Стрелки влево и вправо переключают дни`}
            tabIndex={0}
            onPointerMove={handlePointer}
            onPointerDown={handlePointer}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive((current) => current ?? dates.length - 1)}
            onBlur={() => setActive(null)}
            onKeyDown={handleKey}
          >
            <svg width={width} height={HEIGHT} aria-hidden>
              {ticks.map((tick) => (
                <g key={tick}>
                  <line
                    x1={PLOT.left}
                    x2={width - PLOT.right}
                    y1={y(tick)}
                    y2={y(tick)}
                    className={tick === 0 ? styles.baseline : styles.grid}
                  />
                  <text x={PLOT.left - 8} y={y(tick) + 4} textAnchor="end" className={styles.axis}>
                    {axisCurrency && scaleMax >= 4
                      ? formatMoneyCompact({ amount: String(tick), currency: axisCurrency })
                      : chartValue(tick, axisCurrency)}
                  </text>
                </g>
              ))}
              {dateTickIndexes(dates.length, Math.max(2, Math.floor(plotWidth / 62))).map(
                (index) => (
                  <text
                    key={dates[index]}
                    x={xAt(index)}
                    y={HEIGHT - 8}
                    textAnchor="middle"
                    className={styles.axis}
                  >
                    {formatDashboardDay(dates[index]).slice(0, 5)}
                  </text>
                ),
              )}
              {activeIndex !== null ? (
                <line
                  x1={xAt(activeIndex)}
                  x2={xAt(activeIndex)}
                  y1={PLOT.top}
                  y2={baseline}
                  className={styles.crosshair}
                />
              ) : null}
              {series.map((item) => (
                <g key={item.id} stroke={item.color} fill={item.color}>
                  {lineSegments(item.points).map((segment) => {
                    const last = segment[segment.length - 1]
                    // Отрезок к незавершённому дню рисуется пунктиром: это не падение показателя.
                    const open = last.date === unfinished
                    const solid = open ? segment.slice(0, -1) : segment
                    return (
                      <g key={segment[0].date}>
                        {single && segment.length > 1 ? (
                          <polygon
                            points={`${x(segment[0].date)},${baseline} ${path(segment)} ${x(last.date)},${baseline}`}
                            stroke="none"
                            fillOpacity={0.08}
                          />
                        ) : null}
                        <polyline
                          points={path(solid)}
                          className={styles.line}
                          strokeDasharray={item.dash}
                        />
                        {open ? (
                          <>
                            <polyline
                              points={path(segment.slice(-2))}
                              className={styles.line}
                              strokeDasharray="2 5"
                            />
                            <circle
                              cx={x(last.date)}
                              cy={y(last.value)}
                              r={4}
                              className={styles.openDot}
                            />
                          </>
                        ) : segment.length === 1 ? (
                          <circle cx={x(last.date)} cy={y(last.value)} r={4} stroke="none" />
                        ) : null}
                      </g>
                    )
                  })}
                  {item.points.map((point) =>
                    point.date === activeDate && point.value !== null ? (
                      <circle
                        key={point.date}
                        cx={x(point.date)}
                        cy={y(point.value)}
                        r={5}
                        className={styles.activeDot}
                      />
                    ) : null,
                  )}
                </g>
              ))}
            </svg>
            {activeIndex !== null && activeDate ? (
              <div
                className={styles.tooltip}
                role="status"
                style={
                  xAt(activeIndex) > width / 2
                    ? { right: width - xAt(activeIndex) + 12 }
                    : { left: xAt(activeIndex) + 12 }
                }
              >
                <div className={styles.tooltipDate}>
                  {formatDashboardDay(activeDate)}
                  {activeDate === unfinished ? ' · день не завершён' : ''}
                </div>
                {series.map((item) => (
                  <div key={item.id} className={styles.tooltipRow}>
                    <LineKey item={item} />
                    <strong>
                      {chartValue(
                        item.points.find((point) => point.date === activeDate)?.value,
                        item.currency,
                      )}
                    </strong>
                    {single ? null : <span>{item.label}</span>}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </article>
  )
}

function LineKey({ item }: { item: DashboardChartSeries }) {
  return (
    <svg width={16} height={4} className={styles.key} aria-hidden>
      <line
        x1={0}
        x2={16}
        y1={2}
        y2={2}
        stroke={item.color}
        strokeWidth={3}
        strokeDasharray={item.dash}
      />
    </svg>
  )
}
