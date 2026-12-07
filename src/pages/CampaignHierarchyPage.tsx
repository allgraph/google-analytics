import { Breadcrumb, Button, Card, Empty } from 'antd'
import type { TableColumnsType } from 'antd'
import type { SortOrder as TableSortOrder } from 'antd/es/table/interface'
import { Settings2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAdsAccountsQuery, useAnalyticsBreakdownListQuery } from '../api/hooks'
import type {
  AdvertisingMetrics,
  GoogleAdsAd,
  GoogleAdsAdGroup,
  GoogleAdsCampaign,
  GoogleAdsEntity,
  ListEnvelope,
} from '../api/types'
import { ApiErrorState } from '../components/ApiErrorState'
import { GoogleAdsAccountPicker } from '../components/GoogleAdsAccountPicker'
import { ColumnSettings, DataTable, ExportButton, FilterBar, ValueCell } from '../components/list'
import { pendingColumn } from '../components/pending'
import { useColumnPreferences } from '../lib/columnPreferences'
import { formatMoney, formatNumber, formatPercent } from '../lib/format'
import { accountIdsFromUrl, accountIdsToUrl } from '../lib/googleAdsUrlState'
import { useUrlFilters, type UrlFiltersApi } from '../lib/useUrlFilters'
import { appRoutes } from '../routing/routes'
import type { ApiError } from '../services/api'
import pageStyles from './Page.module.css'
import styles from './GoogleAdsEntitiesPage.module.css'
import hierarchyStyles from './CampaignHierarchyPage.module.css'
import {
  hierarchyEntityQueryFromUrl,
  hierarchyNavigationSearch,
  hierarchyReferenceQueryFromUrl,
  type HierarchyPageKind,
} from './campaignHierarchy'

const pageConfig = {
  campaigns: {
    title: 'Campaigns',
    heading: 'Кампании',
    subtitle: 'Клик по строке открывает группы объявлений',
  },
  'ad-groups': {
    title: 'Ad Groups',
    heading: 'Группы объявлений',
    subtitle: 'Клик по строке открывает объявления группы',
  },
  ads: {
    title: 'Ads',
    heading: 'Объявления',
    subtitle: 'Клик по строке открывает ключевые слова',
  },
} as const

const labels: Record<string, string> = {
  account: 'Аккаунт',
  campaign: 'Кампания',
  ad_group: 'Группа',
  campaign_id: 'Campaign ID',
  ad_group_id: 'Ad Group ID',
  ad_id: 'Ad ID',
  name: 'Название',
  type: 'Тип',
  status: 'Статус',
  headline: 'Заголовок',
  impressions: 'Показы',
  clicks: 'Клики',
  ctr: 'CTR',
  average_cpc: 'CPC',
  spend: 'Расход',
  conversions: 'Конверсии',
  cpa: 'CPA',
  conversion_value: 'Conversion Value',
  roas: 'ROAS',
}

const statusLabels = {
  enabled: 'Активно',
  paused: 'Приостановлено',
  removed: 'Удалено',
} as const

type TableSortState = Pick<UrlFiltersApi, 'sort' | 'order'>

const ATTRIBUTES_PENDING = 'analytics.row-attributes'

function sortOrder(filters: TableSortState, key: string): TableSortOrder {
  return filters.sort === key ? (filters.order === 'asc' ? 'ascend' : 'descend') : null
}

function StatusPill({ status }: { status: GoogleAdsEntity['status'] }) {
  const label = status ? statusLabels[status] : undefined
  if (!status || !label) return <ValueCell value={null} />
  return (
    <span className={`${styles.status} ${styles[status]}`}>
      <span className={styles.statusDot} aria-hidden />
      {label}
    </span>
  )
}

function metricColumns<T extends GoogleAdsEntity>(
  filters: TableSortState,
  extended = false,
): TableColumnsType<T> {
  const metric = (
    key: keyof AdvertisingMetrics,
    title: string,
    render: (value: AdvertisingMetrics[keyof AdvertisingMetrics]) => string,
  ) => ({
    key: String(key),
    title,
    sorter: true,
    sortOrder: sortOrder(filters, String(key)),
    align: 'right' as const,
    render: (_value: unknown, row: T) => render(row.metrics[key]),
  })

  const averageCpc = metric('average_cpc', labels.average_cpc, (value) =>
    formatMoney(value as AdvertisingMetrics['average_cpc']),
  )
  const cpa = metric('cpa', labels.cpa, (value) => formatMoney(value as AdvertisingMetrics['cpa']))
  // В разрезах ad_group и ad backend не отдаёт CPC и CPA — колонки остаются на месте заглушкой.
  const columns: TableColumnsType<T> = [
    metric('impressions', labels.impressions, (value) => formatNumber(value as number)),
    metric('clicks', labels.clicks, (value) => formatNumber(value as number)),
    metric('ctr', labels.ctr, (value) =>
      formatPercent(value === null ? null : (value as number) * 100),
    ),
    extended ? averageCpc : pendingColumn<T>('analytics.hierarchy-cpc-cpa', averageCpc),
    metric('spend', labels.spend, (value) => formatMoney(value as AdvertisingMetrics['spend'])),
    metric('conversions', labels.conversions, (value) => formatNumber(value as number)),
    extended ? cpa : pendingColumn<T>('analytics.hierarchy-cpc-cpa', cpa),
  ]

  if (extended) {
    columns.push(
      metric('conversion_value', labels.conversion_value, (value) =>
        formatMoney(value as AdvertisingMetrics['conversion_value']),
      ),
      metric('roas', labels.roas, (value) =>
        value === null ? '—' : `${formatNumber(value as number)}×`,
      ),
    )
  }

  return columns
}

function baseColumns<T extends GoogleAdsEntity>(
  accountNames: ReadonlyMap<string, string>,
): TableColumnsType<T> {
  // Аккаунт, статус, тип и родителей backend в строке разреза пока не отдаёт.
  return [
    pendingColumn<T>(ATTRIBUTES_PENDING, {
      key: 'account',
      title: labels.account,
      width: 210,
      render: (_value, row) => (
        <ValueCell
          value={
            row.google_ads_account_id
              ? (accountNames.get(row.google_ads_account_id) ?? row.google_ads_account_id)
              : null
          }
        />
      ),
    }),
  ]
}

function campaignColumns(
  filters: TableSortState,
  accountNames: ReadonlyMap<string, string>,
): TableColumnsType<GoogleAdsCampaign> {
  return [
    ...baseColumns<GoogleAdsCampaign>(accountNames),
    {
      key: 'campaign_id',
      title: labels.campaign_id,
      dataIndex: 'campaign_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'campaign_id'),
      className: hierarchyStyles.mono,
    },
    {
      key: 'name',
      title: labels.name,
      dataIndex: 'name',
      fixed: 'left',
      sorter: true,
      sortOrder: sortOrder(filters, 'name'),
      render: (value) => <strong className={hierarchyStyles.entityName}>{value ?? '—'}</strong>,
    },
    pendingColumn<GoogleAdsCampaign>(ATTRIBUTES_PENDING, {
      key: 'status',
      title: labels.status,
      dataIndex: 'status',
      sorter: true,
      sortOrder: sortOrder(filters, 'status'),
      render: (value) => <StatusPill status={value} />,
    }),
    pendingColumn<GoogleAdsCampaign>(ATTRIBUTES_PENDING, {
      key: 'type',
      title: 'Тип кампании',
      dataIndex: 'type',
      sorter: true,
      sortOrder: sortOrder(filters, 'type'),
      render: (value) => <ValueCell value={value} />,
    }),
    ...metricColumns<GoogleAdsCampaign>(filters, true),
  ]
}

function adGroupColumns(
  filters: TableSortState,
  accountNames: ReadonlyMap<string, string>,
  campaignNames: ReadonlyMap<string, string>,
): TableColumnsType<GoogleAdsAdGroup> {
  return [
    ...baseColumns<GoogleAdsAdGroup>(accountNames),
    pendingColumn<GoogleAdsAdGroup>(ATTRIBUTES_PENDING, {
      key: 'campaign_id',
      title: labels.campaign,
      dataIndex: 'campaign_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'campaign_id'),
      render: (value) => <ValueCell value={campaignNames.get(value) ?? value} />,
    }),
    {
      key: 'ad_group_id',
      title: labels.ad_group_id,
      dataIndex: 'ad_group_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'ad_group_id'),
      className: hierarchyStyles.mono,
    },
    {
      key: 'name',
      title: labels.name,
      dataIndex: 'name',
      fixed: 'left',
      sorter: true,
      sortOrder: sortOrder(filters, 'name'),
      render: (value) => <strong className={hierarchyStyles.entityName}>{value ?? '—'}</strong>,
    },
    pendingColumn<GoogleAdsAdGroup>(ATTRIBUTES_PENDING, {
      key: 'status',
      title: labels.status,
      dataIndex: 'status',
      sorter: true,
      sortOrder: sortOrder(filters, 'status'),
      render: (value) => <StatusPill status={value} />,
    }),
    ...metricColumns<GoogleAdsAdGroup>(filters),
  ]
}

function adColumns(
  filters: TableSortState,
  accountNames: ReadonlyMap<string, string>,
  campaignNames: ReadonlyMap<string, string>,
  adGroupNames: ReadonlyMap<string, string>,
): TableColumnsType<GoogleAdsAd> {
  return [
    ...baseColumns<GoogleAdsAd>(accountNames),
    pendingColumn<GoogleAdsAd>(ATTRIBUTES_PENDING, {
      key: 'campaign_id',
      title: labels.campaign,
      dataIndex: 'campaign_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'campaign_id'),
      render: (value) => <ValueCell value={campaignNames.get(value) ?? value} />,
    }),
    pendingColumn<GoogleAdsAd>(ATTRIBUTES_PENDING, {
      key: 'ad_group_id',
      title: labels.ad_group,
      dataIndex: 'ad_group_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'ad_group_id'),
      render: (value) => <ValueCell value={adGroupNames.get(value) ?? value} />,
    }),
    {
      key: 'ad_id',
      title: labels.ad_id,
      dataIndex: 'ad_id',
      sorter: true,
      sortOrder: sortOrder(filters, 'ad_id'),
      className: hierarchyStyles.mono,
    },
    pendingColumn<GoogleAdsAd>(ATTRIBUTES_PENDING, {
      key: 'type',
      title: labels.type,
      dataIndex: 'type',
      sorter: true,
      sortOrder: sortOrder(filters, 'type'),
      render: (value) => <ValueCell value={value} />,
    }),
    pendingColumn<GoogleAdsAd>(ATTRIBUTES_PENDING, {
      key: 'status',
      title: labels.status,
      dataIndex: 'status',
      sorter: true,
      sortOrder: sortOrder(filters, 'status'),
      render: (value) => <StatusPill status={value} />,
    }),
    pendingColumn<GoogleAdsAd>(ATTRIBUTES_PENDING, {
      key: 'name',
      title: labels.headline,
      dataIndex: 'name',
      sorter: true,
      sortOrder: sortOrder(filters, 'name'),
      render: (value) => <ValueCell value={value} />,
    }),
    ...metricColumns<GoogleAdsAd>(filters),
  ]
}

function EntityTable<T extends GoogleAdsEntity>({
  query,
  columns,
  filters,
  visibleKeys,
  onRowClick,
}: {
  query: UseQueryResult<ListEnvelope<T>, ApiError>
  columns: TableColumnsType<T>
  filters: UrlFiltersApi
  visibleKeys: string[]
  onRowClick?: (row: T) => void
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
      sortPending="analytics.sorting"
    />
  )
}

export function CampaignHierarchyPage({ kind }: { kind: HierarchyPageKind }) {
  const filters = useUrlFilters()
  const navigate = useNavigate()
  const location = useLocation()
  const accountsQuery = useAdsAccountsQuery({ page: 1, per_page: 100 })
  const accounts = useMemo(() => accountsQuery.data?.data ?? [], [accountsQuery.data])
  const availableAccountIds = useMemo(() => accounts.map((account) => account.id), [accounts])
  const selectedAccountIds = useMemo(
    () => accountIdsFromUrl(filters.filters, availableAccountIds),
    [availableAccountIds, filters.filters],
  )
  const allAccountsInUrl = !filters.filters.ads_account_ids && !filters.filters.ads_account_id
  const allAccountsSelected =
    accounts.length > 0 && selectedAccountIds.length === availableAccountIds.length

  const queryParams = {
    ...hierarchyEntityQueryFromUrl(filters, kind),
    ...(allAccountsInUrl ? {} : { ads_account_ids: selectedAccountIds }),
  }
  const campaignReferenceParams = {
    ...hierarchyReferenceQueryFromUrl(filters),
    ...(allAccountsInUrl ? {} : { ads_account_ids: selectedAccountIds }),
  }
  const adGroupReferenceParams = {
    ...hierarchyReferenceQueryFromUrl(filters, true),
    ...(allAccountsInUrl ? {} : { ads_account_ids: selectedAccountIds }),
  }
  const groupBy = kind === 'campaigns' ? 'campaign' : kind === 'ad-groups' ? 'ad_group' : 'ad'

  const campaignsQuery = useAnalyticsBreakdownListQuery<GoogleAdsCampaign>(
    { ...queryParams, group_by: 'campaign' },
    { enabled: kind === 'campaigns' && selectedAccountIds.length > 0 },
  )
  const adGroupsQuery = useAnalyticsBreakdownListQuery<GoogleAdsAdGroup>(
    { ...queryParams, group_by: 'ad_group' },
    { enabled: kind === 'ad-groups' && selectedAccountIds.length > 0 },
  )
  const adsQuery = useAnalyticsBreakdownListQuery<GoogleAdsAd>(
    { ...queryParams, group_by: 'ad' },
    { enabled: kind === 'ads' && selectedAccountIds.length > 0 },
  )
  const campaignReferences = useAnalyticsBreakdownListQuery<GoogleAdsCampaign>(
    { ...campaignReferenceParams, group_by: 'campaign' },
    { enabled: kind !== 'campaigns' && selectedAccountIds.length > 0 },
  )
  const adGroupReferences = useAnalyticsBreakdownListQuery<GoogleAdsAdGroup>(
    { ...adGroupReferenceParams, group_by: 'ad_group' },
    { enabled: kind === 'ads' && selectedAccountIds.length > 0 },
  )

  const accountNames = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts],
  )
  const campaignNames = useMemo(
    () =>
      new Map(
        (campaignReferences.data?.data ?? []).map((campaign) => [
          campaign.campaign_id,
          campaign.name ?? campaign.campaign_id,
        ]),
      ),
    [campaignReferences.data],
  )
  const adGroupNames = useMemo(
    () =>
      new Map(
        (adGroupReferences.data?.data ?? []).map((group) => [
          group.ad_group_id,
          group.name ?? group.ad_group_id,
        ]),
      ),
    [adGroupReferences.data],
  )

  const tableSort = useMemo(
    () => ({ sort: filters.sort, order: filters.order }),
    [filters.sort, filters.order],
  )
  const columns = useMemo(() => {
    if (kind === 'campaigns') return campaignColumns(tableSort, accountNames)
    if (kind === 'ad-groups') return adGroupColumns(tableSort, accountNames, campaignNames)
    return adColumns(tableSort, accountNames, campaignNames, adGroupNames)
  }, [accountNames, adGroupNames, campaignNames, kind, tableSort])
  const columnKeys = useMemo(() => columns.map((column) => String(column.key)), [columns])
  const preferences = useColumnPreferences(`google-ads.${kind}`, columnKeys)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const goTo = (
    pathname: string,
    values: { campaignId?: string | null; adGroupId?: string | null },
  ) => {
    navigate({
      pathname,
      search: hierarchyNavigationSearch(location.search, values),
    })
  }

  const campaignOptions = (campaignReferences.data?.data ?? []).map((campaign) => ({
    value: campaign.campaign_id,
    label: campaign.name ?? campaign.campaign_id,
  }))
  const adGroupOptions = (adGroupReferences.data?.data ?? []).map((group) => ({
    value: group.ad_group_id,
    label: group.name ?? group.ad_group_id,
  }))
  const baseFilters = [
    ...(kind !== 'campaigns'
      ? [
          {
            key: 'campaign_id',
            label: 'Кампания',
            options: campaignOptions,
            allLabel: campaignReferences.isPending ? 'Загрузка…' : 'Все',
            clearOnChange: ['ad_group_id', 'ad_id'],
          },
        ]
      : []),
    ...(kind === 'ads'
      ? [
          {
            key: 'ad_group_id',
            label: 'Группа',
            options: adGroupOptions,
            allLabel: adGroupReferences.isPending ? 'Загрузка…' : 'Все',
          },
        ]
      : []),
    {
      key: 'status',
      label: 'Статус',
      options: Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
      pending: 'analytics.status-filters',
    },
  ]
  const moreFilters = [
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
    { key: 'region', label: 'Регион', text: true, pending: 'analytics.geo-filters' },
    { key: 'city', label: 'Город', text: true },
    { key: 'geo_id', label: 'Geo ID', text: true, pending: 'analytics.geo-filters' },
  ]

  const breadcrumbItems =
    kind === 'campaigns'
      ? []
      : [
          {
            title: (
              <button
                className={hierarchyStyles.breadcrumbLink}
                type="button"
                onClick={() => goTo(appRoutes.campaigns, { campaignId: null, adGroupId: null })}
              >
                Campaigns
              </button>
            ),
          },
          ...(kind === 'ads'
            ? [
                {
                  title: (
                    <button
                      className={hierarchyStyles.breadcrumbLink}
                      type="button"
                      onClick={() =>
                        goTo(appRoutes.adGroups, {
                          campaignId: filters.filters.campaign_id,
                          adGroupId: null,
                        })
                      }
                    >
                      Ad Groups
                    </button>
                  ),
                },
              ]
            : []),
          { title: pageConfig[kind].title },
        ]

  const table = () => {
    if (accountsQuery.isPending) return <Card loading />
    if (accountsQuery.isError) {
      return (
        <div className={hierarchyStyles.state}>
          <ApiErrorState error={accountsQuery.error} />
          <Button onClick={() => void accountsQuery.refetch()}>Повторить</Button>
        </div>
      )
    }
    if (!accounts.length) return <Empty description="Google Ads аккаунты ещё не добавлены" />
    if (!selectedAccountIds.length) return <Empty description="Выберите Google Ads аккаунты" />

    if (kind === 'campaigns') {
      return (
        <EntityTable
          query={campaignsQuery}
          columns={columns as TableColumnsType<GoogleAdsCampaign>}
          filters={filters}
          visibleKeys={preferences.visibleKeys}
          onRowClick={(row) =>
            goTo(appRoutes.adGroups, { campaignId: row.campaign_id, adGroupId: null })
          }
        />
      )
    }
    if (kind === 'ad-groups') {
      return (
        <EntityTable
          query={adGroupsQuery}
          columns={columns as TableColumnsType<GoogleAdsAdGroup>}
          filters={filters}
          visibleKeys={preferences.visibleKeys}
          onRowClick={(row) =>
            goTo(appRoutes.ads, {
              // Родителя в строке нет — сохраняем кампанию, уже выбранную в фильтре.
              campaignId: row.campaign_id ?? undefined,
              adGroupId: row.ad_group_id,
            })
          }
        />
      )
    }
    return (
      <EntityTable
        query={adsQuery}
        columns={columns as TableColumnsType<GoogleAdsAd>}
        filters={filters}
        visibleKeys={preferences.visibleKeys}
        onRowClick={(row) =>
          navigate({
            pathname: appRoutes.keywords,
            search: hierarchyNavigationSearch(location.search, {
              campaignId: row.campaign_id ?? undefined,
              adGroupId: row.ad_group_id ?? undefined,
              adId: row.ad_id,
            }),
          })
        }
      />
    )
  }

  return (
    <div className={pageStyles.page}>
      <header className={styles.header}>
        <div className={hierarchyStyles.titleLine}>
          <h1 className={pageStyles.title}>{pageConfig[kind].title}</h1>
          <span>{pageConfig[kind].subtitle}</span>
        </div>
      </header>
      {breadcrumbItems.length ? (
        <Breadcrumb className={hierarchyStyles.breadcrumb} items={breadcrumbItems} />
      ) : null}
      <Card className={styles.card} variant="outlined">
        <div className={styles.toolbar}>
          <FilterBar
            filters={filters}
            leading={
              <GoogleAdsAccountPicker
                accounts={accounts}
                selectedIds={selectedAccountIds}
                allSelected={allAccountsSelected}
                loading={accountsQuery.isPending}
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
            base={baseFilters}
            more={moreFilters}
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
        </div>
        <div className={hierarchyStyles.tableHeading}>
          <div>
            <h2>{pageConfig[kind].heading}</h2>
            <p>{pageConfig[kind].subtitle}</p>
          </div>
        </div>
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
