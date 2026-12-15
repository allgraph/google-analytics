import { Alert, Breadcrumb, Button, Card, Empty, Tooltip } from 'antd'
import type { TableColumnsType } from 'antd'
import type { SortOrder as TableSortOrder } from 'antd/es/table/interface'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, LockKeyhole, Settings2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAdsAccountsQuery, useAnalyticsBreakdownListQuery } from '../api/hooks'
import type {
  GoogleAdsEntity,
  AdvertisingMetrics,
  GoogleAdsKeyword,
  GoogleAdsSearchTerm,
  ListEnvelope,
} from '../api/types'
import { GoogleAdsAccountPicker } from '../components/GoogleAdsAccountPicker'
import { ApiErrorState } from '../components/ApiErrorState'
import { ColumnSettings, DataTable, ExportButton, FilterBar, ValueCell } from '../components/list'
import { useColumnPreferences } from '../lib/columnPreferences'
import { formatMoney, formatNumber, formatPercent } from '../lib/format'
import { accountIdsFromUrl, accountIdsToUrl } from '../lib/googleAdsUrlState'
import { useUrlFilters, type UrlFiltersApi } from '../lib/useUrlFilters'
import { appRoutes } from '../routing/routes'
import type { ApiError } from '../services/api'
import pageStyles from './Page.module.css'
import styles from './GoogleAdsEntitiesPage.module.css'
import {
  entityNavigationSearch,
  entityQueryFromUrl,
  keywordSearchTermsSearch,
  searchTermLabel,
} from './googleAdsEntityPage'
import hierarchyStyles from './CampaignHierarchyPage.module.css'

type PageKind = 'keywords' | 'search-terms'

const labels = {
  name: 'Ключевое слово',
  search_term: 'Поисковый запрос',
  match_type: 'Тип соответствия',
  status: 'Статус',
  campaign_id: 'Кампания',
  ad_group_id: 'Группа',
  keyword_id: 'Keyword ID',
  spend: 'Расход',
  impressions: 'Показы',
  clicks: 'Клики',
  ctr: 'CTR',
  average_cpc: 'Средний CPC',
  conversions: 'Конверсии',
  conversion_rate: 'Коэф. конверсии',
  cpa: 'CPA',
  conversion_value: 'Ценность конверсий',
  roas: 'ROAS',
} as const

const matchLabels = { broad: 'Широкое', phrase: 'Фразовое', exact: 'Точное' } as const
const statusLabels = { enabled: 'Активно', paused: 'Приостановлено', removed: 'Удалено' } as const
/** У поисковой фразы свой набор статусов: это её отношение к ключевым словам, а не показ. */
const searchTermStatusLabels = {
  none: 'Не добавлена',
  added: 'Добавлена как ключ',
  excluded: 'Исключена',
} as const

type TableSortState = Pick<UrlFiltersApi, 'sort' | 'order'>

/** Статус-пилюля из прототипа: точка + подпись, цвет по состоянию. */
function StatusPill({ status }: { status: keyof typeof statusLabels }) {
  if (!statusLabels[status]) return <ValueCell value={null} />
  return (
    <span className={`${styles.status} ${styles[status]}`}>
      <span className={styles.statusDot} aria-hidden />
      {statusLabels[status]}
    </span>
  )
}

function sortOrder(filters: TableSortState, key: string): TableSortOrder {
  return filters.sort === key ? (filters.order === 'asc' ? 'ascend' : 'descend') : null
}

/** Название родителя из строки backend; если его нет, показывается ID. */
function ParentCell({ id, name }: { id: unknown; name: string | null | undefined }) {
  if (typeof id !== 'string' || !id) return <ValueCell value={name ?? null} />
  return name ? <span title={id}>{name}</span> : <span className={hierarchyStyles.mono}>{id}</span>
}

function commonColumns<T extends GoogleAdsEntity>(
  filters: TableSortState,
  accountNames: ReadonlyMap<string, string>,
): TableColumnsType<T> {
  const metric = (
    key: keyof AdvertisingMetrics,
    title: string,
    render: (value: never) => string,
  ) => ({
    key: String(key),
    title,
    sorter: true,
    sortOrder: sortOrder(filters, String(key)),
    align: 'right' as const,
    render: (_value: unknown, row: T) => render(row.metrics[key] as never),
  })
  return [
    {
      key: 'account',
      title: 'Аккаунт',
      render: (_value: unknown, row: T) => (
        <ValueCell
          value={
            row.google_ads_account_id
              ? (accountNames.get(row.google_ads_account_id) ?? row.google_ads_account_id)
              : null
          }
        />
      ),
    },
    {
      key: 'match_type',
      title: labels.match_type,
      dataIndex: 'match_type',
      sorter: true,
      sortOrder: sortOrder(filters, 'match_type'),
      render: (value) => (
        <ValueCell value={value ? matchLabels[value as keyof typeof matchLabels] : null} />
      ),
    },
    {
      key: 'status',
      title: labels.status,
      dataIndex: 'status',
      sorter: true,
      sortOrder: sortOrder(filters, 'status'),
      render: (value) => <StatusPill status={value as keyof typeof statusLabels} />,
    },
    {
      key: 'campaign_id',
      title: labels.campaign_id,
      dataIndex: 'campaign_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'campaign_id'),
      render: (value, row) => <ParentCell id={value} name={row.campaign_name} />,
    },
    {
      key: 'ad_group_id',
      title: labels.ad_group_id,
      dataIndex: 'ad_group_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'ad_group_id'),
      render: (value, row) => <ParentCell id={value} name={row.ad_group_name} />,
    },
    {
      key: 'keyword_id',
      title: labels.keyword_id,
      dataIndex: 'keyword_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'keyword_id'),
    },
    metric('spend', labels.spend, formatMoney),
    metric('impressions', labels.impressions, formatNumber),
    metric('clicks', labels.clicks, formatNumber),
    metric('ctr', labels.ctr, (value) =>
      formatPercent(value === null ? null : Number(value) * 100),
    ),
    metric('average_cpc', labels.average_cpc, formatMoney),
    metric('conversions', labels.conversions, formatNumber),
    metric('conversion_rate', labels.conversion_rate, (value) =>
      formatPercent(value === null ? null : Number(value) * 100),
    ),
    metric('cpa', labels.cpa, formatMoney),
    metric('conversion_value', labels.conversion_value, formatMoney),
    metric('roas', labels.roas, (value) => (value === null ? '—' : `${formatNumber(value)}×`)),
  ]
}

function keywordColumns(
  filters: TableSortState,
  accountNames: ReadonlyMap<string, string>,
): TableColumnsType<GoogleAdsKeyword> {
  return [
    {
      key: 'name',
      title: labels.name,
      dataIndex: 'name',
      fixed: 'left',
      sorter: true,
      sortOrder: sortOrder(filters, 'name'),
      render: (value) => <ValueCell value={value} />,
    },
    ...commonColumns<GoogleAdsKeyword>(filters, accountNames),
  ]
}

const entityMobileFields: Array<{
  key: string
  label: string
  render: (row: GoogleAdsEntity, accountNames: ReadonlyMap<string, string>) => ReactNode
}> = [
  {
    key: 'account',
    label: 'Аккаунт',
    render: (row, accountNames) => (
      <ValueCell
        value={
          row.google_ads_account_id
            ? (accountNames.get(row.google_ads_account_id) ?? row.google_ads_account_id)
            : null
        }
      />
    ),
  },
  {
    key: 'match_type',
    label: labels.match_type,
    render: (row) => <ValueCell value={row.match_type ? matchLabels[row.match_type] : null} />,
  },
  {
    key: 'status',
    label: labels.status,
    render: (row) => <StatusPill status={row.status as keyof typeof statusLabels} />,
  },
  {
    key: 'campaign_id',
    label: labels.campaign_id,
    render: (row) => <ParentCell id={row.campaign_id} name={row.campaign_name} />,
  },
  {
    key: 'ad_group_id',
    label: labels.ad_group_id,
    render: (row) => <ParentCell id={row.ad_group_id} name={row.ad_group_name} />,
  },
  {
    key: 'keyword_id',
    label: labels.keyword_id,
    render: (row) => <ValueCell value={row.keyword_id} />,
  },
  { key: 'spend', label: labels.spend, render: (row) => formatMoney(row.metrics.spend) },
  {
    key: 'impressions',
    label: labels.impressions,
    render: (row) => formatNumber(row.metrics.impressions),
  },
  { key: 'clicks', label: labels.clicks, render: (row) => formatNumber(row.metrics.clicks) },
  {
    key: 'ctr',
    label: labels.ctr,
    render: (row) => formatPercent(row.metrics.ctr === null ? null : row.metrics.ctr * 100),
  },
  {
    key: 'average_cpc',
    label: labels.average_cpc,
    render: (row) => formatMoney(row.metrics.average_cpc),
  },
  {
    key: 'conversions',
    label: labels.conversions,
    render: (row) => formatNumber(row.metrics.conversions),
  },
  {
    key: 'conversion_rate',
    label: labels.conversion_rate,
    render: (row) =>
      formatPercent(
        row.metrics.conversion_rate === null ? null : row.metrics.conversion_rate * 100,
      ),
  },
  { key: 'cpa', label: labels.cpa, render: (row) => formatMoney(row.metrics.cpa) },
  {
    key: 'conversion_value',
    label: labels.conversion_value,
    render: (row) => formatMoney(row.metrics.conversion_value),
  },
  {
    key: 'roas',
    label: labels.roas,
    render: (row) => (row.metrics.roas === null ? '—' : `${formatNumber(row.metrics.roas)}×`),
  },
]

function EntityMobileList<T extends GoogleAdsEntity>({
  kind,
  rows,
  visibleKeys,
  accountNames,
  filters,
  onRowClick,
}: {
  kind: PageKind
  rows: T[]
  visibleKeys: string[]
  accountNames: ReadonlyMap<string, string>
  filters: UrlFiltersApi
  onRowClick?: (row: T) => void
}) {
  const mobileFields =
    kind === 'search-terms'
      ? entityMobileFields.map((field) =>
          field.key === 'status'
            ? {
                ...field,
                render: (row: GoogleAdsEntity) => (
                  <ValueCell
                    value={
                      row.search_term_status ? searchTermStatusLabels[row.search_term_status] : null
                    }
                  />
                ),
              }
            : field,
        )
      : entityMobileFields
  const fields = visibleKeys
    .filter((key) => key !== 'name' && key !== 'search_term')
    .map((key) => mobileFields.find((field) => field.key === key))
    .filter((field): field is (typeof mobileFields)[number] => field !== undefined)
  const sortFields = [
    {
      key: kind === 'keywords' ? 'name' : 'search_term',
      label: labels[kind === 'keywords' ? 'name' : 'search_term'],
    },
    ...entityMobileFields.filter((field) => field.key !== 'account'),
  ]
  const cardContent = (row: T) => (
    <>
      <span className={hierarchyStyles.mobileCardTitle}>
        {kind === 'search-terms' && row.privacy_restricted ? (
          <span className={styles.privacy}>
            <LockKeyhole size={14} aria-hidden="true" />
            Скрыто Google Ads
          </span>
        ) : (
          (row.name ?? '—')
        )}
      </span>
      <span className={hierarchyStyles.mobileFields}>
        {fields.map((field) => (
          <span
            className={`${hierarchyStyles.mobileField} ${field.key === 'status' ? hierarchyStyles.mobileStatus : ''}`}
            key={field.key}
          >
            <span>{field.label}</span>
            <strong>{field.render(row, accountNames)}</strong>
          </span>
        ))}
      </span>
    </>
  )

  return (
    <div className={hierarchyStyles.mobileCampaigns}>
      {rows.length ? (
        <>
          <div className={hierarchyStyles.mobileSort}>
            <label htmlFor={`${kind}-mobile-sort`}>Сортировать</label>
            <select
              id={`${kind}-mobile-sort`}
              value={filters.sort ?? ''}
              onChange={(event) =>
                filters.setSort(event.target.value || null, filters.order ?? 'desc')
              }
            >
              <option value="">По умолчанию</option>
              {sortFields.map((field) => (
                <option key={field.key} value={field.key}>
                  {field.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!filters.sort}
              onClick={() =>
                filters.sort &&
                filters.setSort(filters.sort, filters.order === 'asc' ? 'desc' : 'asc')
              }
              aria-label={
                filters.order === 'asc'
                  ? 'Сейчас по возрастанию, переключить на убывание'
                  : 'Сейчас по убыванию, переключить на возрастание'
              }
              title={filters.order === 'asc' ? 'По возрастанию' : 'По убыванию'}
            >
              {filters.order === 'asc' ? (
                <ArrowUpNarrowWide size={18} aria-hidden="true" />
              ) : (
                <ArrowDownWideNarrow size={18} aria-hidden="true" />
              )}
            </button>
          </div>
          <div className={hierarchyStyles.mobileCards}>
            {rows.map((row) =>
              onRowClick ? (
                <button
                  className={hierarchyStyles.mobileCard}
                  key={row.id}
                  onClick={() => onRowClick(row)}
                  type="button"
                >
                  {cardContent(row)}
                </button>
              ) : (
                <div
                  className={`${hierarchyStyles.mobileCard} ${styles.mobileStaticCard}`}
                  key={row.id}
                >
                  {cardContent(row)}
                </div>
              ),
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}

function searchTermColumns(
  filters: TableSortState,
  accountNames: ReadonlyMap<string, string>,
): TableColumnsType<GoogleAdsSearchTerm> {
  return [
    {
      key: 'search_term',
      title: labels.search_term,
      dataIndex: 'name',
      fixed: 'left',
      sorter: true,
      sortOrder: sortOrder(filters, 'search_term'),
      render: (_value, row) =>
        row.privacy_restricted ? (
          <Tooltip title="Google Ads скрыл запрос по требованиям конфиденциальности">
            <span className={styles.privacy}>
              <LockKeyhole size={14} />
              Скрыто Google Ads
            </span>
          </Tooltip>
        ) : (
          <ValueCell value={searchTermLabel(row)} />
        ),
    },
    ...commonColumns<GoogleAdsSearchTerm>(filters, accountNames).map((column) =>
      column.key === 'status'
        ? {
            ...column,
            render: (_value: unknown, row: GoogleAdsSearchTerm) => (
              <ValueCell
                value={
                  row.search_term_status ? searchTermStatusLabels[row.search_term_status] : null
                }
              />
            ),
          }
        : column,
    ),
  ]
}

function EntityTable<T extends GoogleAdsEntity>({
  query,
  columns,
  filters,
  visibleKeys,
  onRowClick,
  renderMobile,
}: {
  query: UseQueryResult<ListEnvelope<T>, ApiError>
  columns: TableColumnsType<T>
  filters: UrlFiltersApi
  visibleKeys: string[]
  onRowClick?: (row: T) => void
  renderMobile?: (rows: T[]) => ReactNode
}) {
  const visible = visibleKeys.length
    ? columns.filter((column) => visibleKeys.includes(String(column.key)))
    : columns.slice(0, 1)
  return (
    <DataTable
      query={query}
      columns={visible}
      filters={filters}
      rowKey="id"
      onRowClick={onRowClick}
      renderMobile={renderMobile}
    />
  )
}

export function GoogleAdsEntitiesPage({ kind }: { kind: PageKind }) {
  const filters = useUrlFilters()
  const navigate = useNavigate()
  const location = useLocation()
  const accounts = useAdsAccountsQuery()
  const accountRows = useMemo(() => accounts.data?.data ?? [], [accounts.data])
  const availableAccountIds = useMemo(() => accountRows.map((account) => account.id), [accountRows])
  const selectedAccountIds = useMemo(
    () => accountIdsFromUrl(filters.filters, availableAccountIds),
    [availableAccountIds, filters.filters],
  )
  const allAccountsInUrl = !filters.filters.ads_account_ids && !filters.filters.ads_account_id
  const allAccountsSelected =
    accountRows.length > 0 && selectedAccountIds.length === availableAccountIds.length
  const accountNames = useMemo(
    () => new Map(accountRows.map((account) => [account.id, account.name])),
    [accountRows],
  )
  const searchKey = kind === 'keywords' ? 'keyword' : 'search_term'
  const queryParams = {
    ...entityQueryFromUrl(filters, searchKey),
    ...(allAccountsInUrl ? {} : { ads_account_ids: selectedAccountIds }),
  }
  const keywords = useAnalyticsBreakdownListQuery<GoogleAdsKeyword>(
    { ...queryParams, group_by: 'keyword' },
    { enabled: kind === 'keywords' && selectedAccountIds.length > 0 },
  )
  const searchTerms = useAnalyticsBreakdownListQuery<GoogleAdsSearchTerm>(
    { ...queryParams, group_by: 'search_term' },
    { enabled: kind === 'search-terms' && selectedAccountIds.length > 0 },
  )
  const [settingsOpen, setSettingsOpen] = useState(false)
  const tableSort = useMemo(
    () => ({ sort: filters.sort, order: filters.order }),
    [filters.sort, filters.order],
  )
  const allColumns = useMemo(
    () =>
      kind === 'keywords'
        ? keywordColumns(tableSort, accountNames)
        : searchTermColumns(tableSort, accountNames),
    [accountNames, kind, tableSort],
  )
  const columnKeys = useMemo(() => allColumns.map((column) => String(column.key)), [allColumns])
  const preferences = useColumnPreferences(`google-ads.${kind}`, columnKeys)

  const title = kind === 'keywords' ? 'Keywords' : 'Search Terms'
  const groupBy = kind === 'keywords' ? 'keyword' : 'search_term'
  const filterBar = (
    <FilterBar
      filters={filters}
      leading={
        <GoogleAdsAccountPicker
          accounts={accountRows}
          selectedIds={selectedAccountIds}
          allSelected={allAccountsSelected}
          loading={accounts.isPending}
          onChange={(ids) =>
            filters.setFilters({
              ads_account_id: null,
              ads_account_ids: accountIdsToUrl(ids, availableAccountIds),
              campaign_id: null,
              ad_group_id: null,
              ad_id: null,
              keyword: null,
              search_term: null,
            })
          }
          onSelectAll={() =>
            filters.setFilters({
              ads_account_id: null,
              ads_account_ids: null,
              campaign_id: null,
              ad_group_id: null,
              ad_id: null,
              keyword: null,
              search_term: null,
            })
          }
        />
      }
      base={[
        {
          key: 'status',
          label: 'Статус',
          options: Object.entries(kind === 'keywords' ? statusLabels : searchTermStatusLabels).map(
            ([value, label]) => ({ value, label }),
          ),
        },
        {
          key: 'match_type',
          label: 'Соответствие',
          options: Object.entries(matchLabels).map(([value, label]) => ({ value, label })),
        },
      ]}
      more={[
        { key: 'campaign_id', label: 'Campaign ID', text: true },
        { key: 'ad_group_id', label: 'Ad Group ID', text: true },
        ...(kind === 'search-terms' ? [{ key: 'keyword', label: 'Keyword ID', text: true }] : []),
        {
          key: 'device',
          label: 'Устройство',
          options: [
            { value: 'DESKTOP', label: 'Компьютеры' },
            { value: 'MOBILE', label: 'Мобильные' },
            { value: 'TABLET', label: 'Планшеты' },
            { value: 'OTHER', label: 'Другие' },
          ],
        },
        { key: 'country', label: 'Страна', text: true },
        { key: 'region', label: 'Регион', text: true },
        { key: 'city', label: 'Город', text: true },
        { key: 'geo_id', label: 'Geo ID', text: true },
      ]}
      search={{
        filterKey: searchKey,
        placeholder: kind === 'keywords' ? 'Найти ключевое слово' : 'Найти поисковый запрос',
      }}
      actions={
        <>
          <Button icon={<Settings2 size={15} />} onClick={() => setSettingsOpen(true)}>
            Колонки
          </Button>
          <ExportButton
            filters={filters}
            groupBy={groupBy}
            columns={preferences.visibleKeys}
            disabled={selectedAccountIds.length === 0}
          />
        </>
      }
    />
  )

  const table = () => {
    if (accounts.isPending) return <Card loading />
    if (accounts.isError) {
      return (
        <div className={hierarchyStyles.state}>
          <ApiErrorState error={accounts.error} />
          <Button onClick={() => void accounts.refetch()}>Повторить</Button>
        </div>
      )
    }
    if (!accountRows.length) return <Empty description="Google Ads аккаунты ещё не добавлены" />
    if (!selectedAccountIds.length) return <Empty description="Выберите Google Ads аккаунты" />

    if (kind === 'keywords') {
      const openSearchTerms = (row: GoogleAdsKeyword) =>
        navigate({
          pathname: appRoutes.searchTerms,
          search: keywordSearchTermsSearch(location.search, row),
        })
      return (
        <EntityTable
          query={keywords}
          columns={allColumns as TableColumnsType<GoogleAdsKeyword>}
          filters={filters}
          visibleKeys={preferences.visibleKeys}
          onRowClick={openSearchTerms}
          renderMobile={(rows) => (
            <EntityMobileList
              kind="keywords"
              rows={rows}
              visibleKeys={preferences.visibleKeys}
              accountNames={accountNames}
              filters={filters}
              onRowClick={openSearchTerms}
            />
          )}
        />
      )
    }

    return (
      <EntityTable
        query={searchTerms}
        columns={allColumns as TableColumnsType<GoogleAdsSearchTerm>}
        filters={filters}
        visibleKeys={preferences.visibleKeys}
        renderMobile={(rows) => (
          <EntityMobileList
            kind="search-terms"
            rows={rows}
            visibleKeys={preferences.visibleKeys}
            accountNames={accountNames}
            filters={filters}
          />
        )}
      />
    )
  }

  return (
    <div className={pageStyles.page}>
      <header className={styles.header}>
        <h1 className={pageStyles.title}>{title}</h1>
        <p className={styles.subtitle}>Статистика Google Ads за выбранный период</p>
      </header>
      <Breadcrumb
        className={hierarchyStyles.breadcrumb}
        items={[
          {
            title: (
              <button
                className={hierarchyStyles.breadcrumbLink}
                type="button"
                onClick={() =>
                  navigate({
                    pathname: appRoutes.campaigns,
                    search: entityNavigationSearch(location.search, {}, [
                      'campaign_id',
                      'ad_group_id',
                      'ad_id',
                      'keyword',
                      'search_term',
                    ]),
                  })
                }
              >
                Campaigns
              </button>
            ),
          },
          {
            title: (
              <button
                className={hierarchyStyles.breadcrumbLink}
                type="button"
                onClick={() =>
                  navigate({
                    pathname: appRoutes.adGroups,
                    search: entityNavigationSearch(location.search, {}, [
                      'ad_group_id',
                      'ad_id',
                      'keyword',
                      'search_term',
                    ]),
                  })
                }
              >
                Ad Groups
              </button>
            ),
          },
          {
            title: (
              <button
                className={hierarchyStyles.breadcrumbLink}
                type="button"
                onClick={() =>
                  navigate({
                    pathname: appRoutes.ads,
                    search: entityNavigationSearch(location.search, {}, [
                      'ad_id',
                      'keyword',
                      'search_term',
                    ]),
                  })
                }
              >
                Ads
              </button>
            ),
          },
          ...(kind === 'search-terms'
            ? [
                {
                  title: (
                    <button
                      className={hierarchyStyles.breadcrumbLink}
                      type="button"
                      onClick={() =>
                        navigate({
                          pathname: appRoutes.keywords,
                          search: entityNavigationSearch(location.search, {}, [
                            'keyword',
                            'search_term',
                            'status',
                          ]),
                        })
                      }
                    >
                      Keywords
                    </button>
                  ),
                },
              ]
            : []),
          { title },
        ]}
      />
      <Card className={styles.card} variant="outlined">
        <div className={styles.toolbar}>{filterBar}</div>
        {kind === 'search-terms' && searchTerms.data?.search_terms_may_be_omitted ? (
          <Alert
            className={styles.privacyNote}
            type="info"
            showIcon
            title="Часть поисковых запросов Google может скрывать"
            description="Google Ads не передаёт запросы, которые не проходят порог конфиденциальности. Такие запросы в отчёт не попадают и системой не восстанавливаются."
          />
        ) : null}
        {table()}
      </Card>
      <ColumnSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        preferences={preferences.preferences}
        setPreferences={preferences.setPreferences}
        labels={labels}
      />
    </div>
  )
}
