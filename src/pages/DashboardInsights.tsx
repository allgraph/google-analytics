import { Alert, Button, Empty, Segmented, Skeleton, Table } from 'antd'
import type { TableColumnsType, TableProps } from 'antd'
import type { SorterResult } from 'antd/es/table/interface'
import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAnalyticsBreakdownQueries, useAnalyticsBreakdownQuery } from '../api/hooks'
import type {
  AnalyticsBreakdownQuery,
  AnalyticsMetricTotal,
  AnalyticsOverviewQuery,
  AnalyticsOverviewRow,
  GoogleAdsAccount,
  SortOrder,
} from '../api/types'
import { ApiErrorState } from '../components/ApiErrorState'
import { appRoutes } from '../routing/routes'
import { formatMoney, formatNumber, formatPercent } from '../lib/format'
import {
  accountCampaignsSearch,
  aggregateDailySeries,
  comparisonDailySeries,
  isAccountBreakdownRow,
  isDayBreakdownRow,
  summarizeDashboardMetrics,
  type AccountDailyBreakdown,
  type DashboardChartMetric,
} from './dashboard'
import { DailyChart } from './DailyChart'
import styles from './DashboardInsights.module.css'

type ChartMode = 'aggregate' | 'comparison'
type SortField =
  | 'account_name'
  | 'spend'
  | 'impressions'
  | 'clicks'
  | 'ctr'
  | 'average_cpc'
  | 'conversions'
  | 'cpa'

interface SortState {
  field: SortField
  order: SortOrder
}

interface DashboardInsightsProps {
  query: AnalyticsOverviewQuery
  accounts: GoogleAdsAccount[]
  totals: AnalyticsMetricTotal[]
}

const chartDefinitions: Array<{
  metric: DashboardChartMetric
  title: string
  hint: string
  summaryLabel: string
}> = [
  {
    metric: 'spend',
    title: 'Расход по дням',
    hint: 'Сколько потрачено на рекламу за день',
    summaryLabel: 'всего за период',
  },
  {
    metric: 'conversions',
    title: 'Конверсии по дням',
    hint: 'Сколько целевых действий принесла реклама',
    summaryLabel: 'всего за период',
  },
  {
    metric: 'cpa',
    title: 'CPA по дням',
    hint: 'Цена одной конверсии: чем ниже, тем лучше',
    summaryLabel: 'в среднем за период',
  },
  {
    metric: 'clicks',
    title: 'Клики по дням',
    hint: 'Сколько раз нажали на объявления',
    summaryLabel: 'всего за период',
  },
]

function tableSortOrder(sort: SortState | null, field: SortField) {
  if (!sort || sort.field !== field) return null
  return sort.order === 'asc' ? ('ascend' as const) : ('descend' as const)
}

function CurrencyTotals({
  totals,
  field,
}: {
  totals: readonly AnalyticsMetricTotal[]
  field: 'spend' | 'average_cpc' | 'cpa'
}) {
  return (
    <span className={styles.currencyTotals}>
      {totals.map((total) => (
        <span key={total.spend.currency}>{formatMoney(total[field])}</span>
      ))}
    </span>
  )
}

function AccountComparisonTable({
  query,
  totals,
  sort,
  onSortChange,
}: {
  query: ReturnType<typeof useAnalyticsBreakdownQuery>
  totals: AnalyticsMetricTotal[]
  sort: SortState | null
  onSortChange: (sort: SortState | null) => void
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const rows = useMemo(
    () => query.data?.data.rows.filter(isAccountBreakdownRow) ?? [],
    [query.data],
  )
  const summary = useMemo(() => summarizeDashboardMetrics(totals), [totals])
  const openCampaigns = (row: AnalyticsOverviewRow) =>
    navigate({
      pathname: appRoutes.campaigns,
      search: accountCampaignsSearch(location.search, row.google_ads_account_id),
    })
  const columns = useMemo<TableColumnsType<AnalyticsOverviewRow>>(
    () => [
      {
        key: 'account_name',
        dataIndex: 'account_name',
        title: 'Аккаунт',
        fixed: 'left',
        width: 220,
        sorter: true,
        sortOrder: tableSortOrder(sort, 'account_name'),
      },
      {
        key: 'spend',
        title: 'Расход',
        width: 140,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'spend'),
        render: (_value, row) => formatMoney(row.metrics.spend),
      },
      {
        key: 'impressions',
        title: 'Показы',
        width: 120,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'impressions'),
        render: (_value, row) => formatNumber(row.metrics.impressions),
      },
      {
        key: 'clicks',
        title: 'Клики',
        width: 110,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'clicks'),
        render: (_value, row) => formatNumber(row.metrics.clicks),
      },
      {
        key: 'ctr',
        title: 'CTR',
        width: 100,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'ctr'),
        render: (_value, row) =>
          formatPercent(row.metrics.ctr === null ? null : row.metrics.ctr * 100),
      },
      {
        key: 'average_cpc',
        title: 'CPC',
        width: 120,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'average_cpc'),
        render: (_value, row) => formatMoney(row.metrics.average_cpc),
      },
      {
        key: 'conversions',
        title: 'Конверсии',
        width: 130,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'conversions'),
        render: (_value, row) => formatNumber(row.metrics.conversions),
      },
      {
        key: 'cpa',
        title: 'CPA',
        width: 120,
        align: 'right',
        sorter: true,
        sortOrder: tableSortOrder(sort, 'cpa'),
        render: (_value, row) => formatMoney(row.metrics.cpa),
      },
    ],
    [sort],
  )

  const handleChange: TableProps<AnalyticsOverviewRow>['onChange'] = (
    _pagination,
    _filters,
    sorter,
  ) => {
    const current = (
      Array.isArray(sorter) ? sorter[0] : sorter
    ) as SorterResult<AnalyticsOverviewRow>
    const field = current.columnKey as SortField | undefined
    if (!field || !current.order) {
      onSortChange(null)
      return
    }
    onSortChange({ field, order: current.order === 'ascend' ? 'asc' : 'desc' })
  }

  if (query.isPending) return <Skeleton active paragraph={{ rows: 6 }} />
  if (query.isError) {
    return (
      <div className={styles.queryState}>
        <ApiErrorState error={query.error} />
        <Button loading={query.isFetching} onClick={() => void query.refetch()}>
          Повторить
        </Button>
      </div>
    )
  }

  return (
    <Table<AnalyticsOverviewRow>
      className={styles.table}
      columns={columns}
      dataSource={rows}
      rowKey="google_ads_account_id"
      size="middle"
      pagination={false}
      scroll={{ x: 1060 }}
      onChange={handleChange}
      sortDirections={['descend', 'ascend']}
      showSorterTooltip={{ target: 'sorter-icon' }}
      locale={{ emptyText: <Empty description="За выбранный период данных нет" /> }}
      onRow={(row) => ({
        className: styles.clickableRow,
        role: 'link',
        tabIndex: 0,
        onClick: () => openCampaigns(row),
        onKeyDown: (event) => {
          if (event.key === 'Enter') openCampaigns(row)
        },
      })}
      summary={() =>
        rows.length ? (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}>
              <strong>Итого</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={1} align="right">
              <CurrencyTotals totals={summary.currencyTotals} field="spend" />
            </Table.Summary.Cell>
            <Table.Summary.Cell index={2} align="right">
              <strong>{formatNumber(summary.impressions)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={3} align="right">
              <strong>{formatNumber(summary.clicks)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={4} align="right">
              <strong>{formatPercent(summary.ctr)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={5} align="right">
              <CurrencyTotals totals={summary.currencyTotals} field="average_cpc" />
            </Table.Summary.Cell>
            <Table.Summary.Cell index={6} align="right">
              <strong>{formatNumber(summary.conversions)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={7} align="right">
              <CurrencyTotals totals={summary.currencyTotals} field="cpa" />
            </Table.Summary.Cell>
          </Table.Summary.Row>
        ) : null
      }
    />
  )
}

export function DashboardInsights({ query, accounts, totals }: DashboardInsightsProps) {
  const [sort, setSort] = useState<SortState | null>(null)
  const [chartMode, setChartMode] = useState<ChartMode>('aggregate')
  const effectiveMode = accounts.length > 1 ? chartMode : 'aggregate'

  const tableParams = useMemo<AnalyticsBreakdownQuery>(
    () => ({
      ...query,
      group_by: 'account',
      page: 1,
      per_page: 100,
      ...(sort ? { sort: sort.field, order: sort.order } : {}),
    }),
    [query, sort],
  )
  const dailyParams = useMemo(
    () => ({ ...query, group_by: 'day' as const, page: 1, per_page: 1000 }),
    [query],
  )
  const comparisonParams = useMemo(
    () =>
      accounts.map((account) => ({
        ...query,
        ads_account_ids: [account.id],
        group_by: 'day' as const,
        page: 1,
        per_page: 1000,
      })),
    [accounts, query],
  )

  const tableQuery = useAnalyticsBreakdownQuery(tableParams)
  const dailyQuery = useAnalyticsBreakdownQuery(dailyParams)
  const comparisonQueries = useAnalyticsBreakdownQueries(comparisonParams, {
    enabled: effectiveMode === 'comparison',
  })

  const aggregateRows = useMemo(
    () => dailyQuery.data?.data.rows.filter(isDayBreakdownRow) ?? [],
    [dailyQuery.data],
  )
  const accountBreakdowns = useMemo<AccountDailyBreakdown[]>(
    () =>
      accounts.map((account, index) => ({
        accountId: account.id,
        accountName: account.name,
        currency: account.currency_code,
        rows: comparisonQueries[index]?.data?.data.rows.filter(isDayBreakdownRow) ?? [],
      })),
    [accounts, comparisonQueries],
  )

  const chartsPending =
    effectiveMode === 'aggregate'
      ? dailyQuery.isPending
      : comparisonQueries.some((item) => item.isPending)
  const chartError =
    effectiveMode === 'aggregate'
      ? dailyQuery.isError
        ? dailyQuery.error
        : null
      : (comparisonQueries.find((item) => item.isError)?.error ?? null)

  const seriesFor = (metric: DashboardChartMetric) =>
    effectiveMode === 'aggregate'
      ? aggregateDailySeries(aggregateRows, metric)
      : comparisonDailySeries(accountBreakdowns, metric)

  return (
    <div className={styles.insights}>
      <section className={styles.panel} aria-labelledby="account-comparison-title">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="account-comparison-title">Сравнение аккаунтов</h2>
            <p>Клик по строке открывает кампании аккаунта за тот же период.</p>
          </div>
        </div>
        <AccountComparisonTable
          query={tableQuery}
          totals={totals}
          sort={sort}
          onSortChange={setSort}
        />
      </section>

      <section className={styles.chartsSection} aria-labelledby="daily-charts-title">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="daily-charts-title">Динамика по дням</h2>
            <p>
              Наведите на график, чтобы увидеть значение за день. Пунктир — сегодняшний день, он ещё
              не завершён.
            </p>
          </div>
          <Segmented<ChartMode>
            value={effectiveMode}
            options={[
              { label: 'Агрегированно', value: 'aggregate' },
              { label: 'Сравнение аккаунтов', value: 'comparison', disabled: accounts.length < 2 },
            ]}
            onChange={setChartMode}
          />
        </div>

        {chartError ? (
          <div className={styles.queryState}>
            <ApiErrorState error={chartError} />
            <Button
              onClick={() => {
                if (effectiveMode === 'aggregate') void dailyQuery.refetch()
                else comparisonQueries.forEach((item) => void item.refetch())
              }}
            >
              Повторить
            </Button>
          </div>
        ) : chartsPending ? (
          <div className={styles.chartGrid} aria-label="Загрузка дневных графиков">
            {chartDefinitions.map((item) => (
              <div key={item.metric} className={styles.chartCard}>
                <Skeleton active paragraph={{ rows: 5 }} />
              </div>
            ))}
          </div>
        ) : aggregateRows.length === 0 && effectiveMode === 'aggregate' ? (
          <Alert type="info" showIcon title="За выбранный период дневных данных нет" />
        ) : (
          <div className={styles.chartGrid}>
            {chartDefinitions.map((item) => (
              <DailyChart
                key={item.metric}
                title={item.title}
                hint={item.hint}
                summaryLabel={item.summaryLabel}
                series={seriesFor(item.metric)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
