import type {
  BackendDataEnvelope,
  BackendListEnvelope,
  BackendPagination,
  AdvertisingMetrics,
  AdvertisingMetricsDto,
  AnalyticsBreakdown,
  AnalyticsBreakdownDto,
  AnalyticsOverview,
  AnalyticsOverviewDto,
  AnalyticsRowDto,
  BreakdownGroup,
  DataEnvelope,
  DataSource,
  GoogleAdsAccount,
  GoogleAdsAccountDto,
  GoogleAdsConnectionStatus,
  GoogleAdsEntityStatus,
  GoogleAdsSyncError,
  GoogleAdsSyncJob,
  GoogleAdsSyncRunDto,
  GoogleAdsSyncStatus,
  GoogleAdsSyncTrigger,
  GoogleAdsMatchType,
  GoogleAdsSearchTermStatus,
  ErrorBody,
  ErrorEnvelope,
  ListEnvelope,
  Money,
  PageParams,
  PaginationMeta,
  ResponseMeta,
  GoogleAdsBreakdownRow,
} from './types'

type QueryPrimitive = string | number | boolean | Date | null | undefined
type QueryValue = QueryPrimitive | readonly QueryPrimitive[]

export interface FormQueryParams extends Partial<PageParams> {
  filters?: Record<string, QueryValue>
  [key: string]: QueryValue | Record<string, QueryValue> | undefined
}

function appendQueryValue(query: URLSearchParams, key: string, value: QueryValue): void {
  if (Array.isArray(value)) {
    if (key === 'ads_account_ids' || key === 'columns') {
      const items = value.filter(
        (item): item is string | number | boolean | Date =>
          item !== null && item !== undefined && item !== '',
      )
      if (items.length > 0) {
        query.append(
          key,
          items.map((item) => (item instanceof Date ? item.toISOString() : String(item))).join(','),
        )
      }
      return
    }
    value.forEach((item) => appendQueryValue(query, key, item))
    return
  }

  if (value === null || value === undefined || value === '') return
  query.append(key, value instanceof Date ? value.toISOString() : String(value))
}

export function toApiQuery(params: object = {}): URLSearchParams {
  const query = new URLSearchParams()
  const { page, per_page: perPage, filters, ...rest } = params as FormQueryParams

  if (page !== undefined || perPage !== undefined) {
    const normalizedPage = Math.max(1, page ?? 1)
    const normalizedPerPage = Math.max(1, perPage ?? 50)
    query.set('limit', String(normalizedPerPage))
    query.set('offset', String((normalizedPage - 1) * normalizedPerPage))
  }

  Object.entries({ ...rest, ...filters }).forEach(([key, value]) => {
    appendQueryValue(query, key, value as QueryValue)
  })

  return query
}

export function withApiQuery(path: string, params?: object): string {
  const [pathname, existingQuery = ''] = path.split('?', 2)
  const query = new URLSearchParams(existingQuery)
  toApiQuery(params).forEach((value, key) => query.append(key, value))
  const queryString = query.toString()
  return queryString ? `${pathname}?${queryString}` : pathname
}

export function fromMinorUnits(amountMinor: number | string | bigint, currency: string): Money {
  const amount = BigInt(amountMinor)
  const sign = amount < 0n ? '-' : ''
  const absoluteAmount = amount < 0n ? -amount : amount
  const major = absoluteAmount / 100n
  const minor = String(absoluteAmount % 100n).padStart(2, '0')

  return { amount: `${sign}${major}.${minor}`, currency }
}

export function toMinorUnits(money: Money): number {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(money.amount)
  if (!match) throw new TypeError(`Invalid money amount: ${money.amount}`)

  const absoluteValue = BigInt(match[2]) * 100n + BigInt(match[3])
  const value = Number(match[1] === '-' ? -absoluteValue : absoluteValue)
  if (!Number.isSafeInteger(value))
    throw new RangeError(`Money amount is too large: ${money.amount}`)
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeMeta(meta: unknown): ResponseMeta {
  if (!isRecord(meta) || !Array.isArray(meta.hidden_fields)) return { hidden_fields: [] }
  return {
    hidden_fields: meta.hidden_fields.filter((field): field is string => typeof field === 'string'),
  }
}

export function normalizePagination(
  pagination: BackendPagination | undefined,
  meta: unknown,
  itemCount: number,
): PaginationMeta {
  const rawMeta = isRecord(meta) ? meta : {}
  const perPage = pagination?.limit ?? asPositiveInteger(rawMeta.per_page) ?? Math.max(1, itemCount)
  const offset = pagination?.offset ?? ((asPositiveInteger(rawMeta.page) ?? 1) - 1) * perPage
  const page = Math.floor(offset / perPage) + 1
  const total = pagination?.total ?? asNonNegativeInteger(rawMeta.total)
  const from = itemCount === 0 ? 0 : offset + 1
  const to = itemCount === 0 ? 0 : offset + itemCount

  return { ...normalizeMeta(meta), page, per_page: perPage, total, from, to }
}

export function mapDataEnvelope<T, U>(
  envelope: DataEnvelope<T>,
  map: (data: T) => U,
): DataEnvelope<U> {
  return { data: map(envelope.data), meta: envelope.meta }
}

export function mapListEnvelope<T, U>(
  envelope: ListEnvelope<T>,
  map: (data: T) => U,
): ListEnvelope<U> {
  return { data: envelope.data.map(map), meta: envelope.meta }
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function moneyOrNull(value: unknown, currency: string): Money | null {
  const amount = finiteNumber(value)
  return amount === null ? null : fromMinorUnits(Math.round(amount), currency)
}

/**
 * Переводит метрики из формата backend во frontend-модель. Поля, которых backend не отдал
 * (набор зависит от разреза), становятся `null` или нулём — исключений функция не бросает.
 */
export function normalizeAdvertisingMetrics(
  metrics: AdvertisingMetricsDto | null | undefined,
  currency: string,
): AdvertisingMetrics {
  const source = metrics ?? {}
  const clicks = finiteNumber(source.ad_clicks) ?? 0
  const conversions = finiteNumber(source.google_conversions) ?? 0
  const ctrPercent = finiteNumber(source.ctr_percent)

  return {
    spend: moneyOrNull(source.google_ads_spend_minor, currency) ?? fromMinorUnits(0, currency),
    impressions: finiteNumber(source.impressions) ?? 0,
    clicks,
    ctr: ctrPercent === null ? null : ctrPercent / 100,
    average_cpc: moneyOrNull(source.average_cpc_minor, currency),
    conversions,
    conversion_rate:
      clicks > 0 ? (finiteNumber(source.conversion_rate) ?? conversions / clicks) : null,
    cpa: moneyOrNull(source.google_ads_cpa_minor, currency),
    conversion_value: moneyOrNull(source.google_conversion_value_minor, currency),
    roas: finiteNumber(source.google_ads_roas),
  }
}

function sumField(rows: readonly AnalyticsRowDto[], field: keyof AdvertisingMetricsDto): number {
  return rows.reduce((sum, row) => sum + (finiteNumber(row.metrics?.[field]) ?? 0), 0)
}

/** Итог по одной валюте: суммы складываются, производные метрики пересчитываются из сумм. */
function totalForCurrency(rows: readonly AnalyticsRowDto[], currency: string): AdvertisingMetrics {
  const spendMinor = sumField(rows, 'google_ads_spend_minor')
  const impressions = sumField(rows, 'impressions')
  const clicks = sumField(rows, 'ad_clicks')
  const conversions = sumField(rows, 'google_conversions')
  const hasValue = rows.some(
    (row) => finiteNumber(row.metrics?.google_conversion_value_minor) !== null,
  )
  const valueMinor = sumField(rows, 'google_conversion_value_minor')

  return {
    spend: fromMinorUnits(Math.round(spendMinor), currency),
    impressions,
    clicks,
    ctr: impressions > 0 ? clicks / impressions : null,
    average_cpc: clicks > 0 ? fromMinorUnits(Math.round(spendMinor / clicks), currency) : null,
    conversions,
    conversion_rate: clicks > 0 ? conversions / clicks : null,
    cpa: conversions > 0 ? fromMinorUnits(Math.round(spendMinor / conversions), currency) : null,
    conversion_value: hasValue ? fromMinorUnits(Math.round(valueMinor), currency) : null,
    roas: hasValue && spendMinor > 0 ? valueMinor / spendMinor : null,
  }
}

function totalsByCurrency(rows: readonly AnalyticsRowDto[]): AdvertisingMetrics[] {
  const currencies = [...new Set(rows.map((row) => row.currency_code))]
  return currencies.map((currency) =>
    totalForCurrency(
      rows.filter((row) => row.currency_code === currency),
      currency,
    ),
  )
}

export function normalizeAnalyticsOverview(overview: AnalyticsOverviewDto): AnalyticsOverview {
  const rows = overview.rows ?? []

  return {
    from: overview.from,
    to: overview.to,
    data_source: normalizeDataSource(overview.data_source),
    rows: rows.map((row) => ({
      google_ads_account_id: row.ads_account_id ?? row.key,
      account_name: row.label ?? row.key,
      metrics: normalizeAdvertisingMetrics(row.metrics, row.currency_code),
    })),
    // Итоги backend отдаёт строками `{ key: 'all', currency_code, metrics }`; если их нет,
    // они считаются по валютам из строк аккаунтов.
    totals: overview.totals ? totalsByCurrency(overview.totals) : totalsByCurrency(rows),
  }
}

/** Backend помечает смешанную выборку значением `all` — для frontend это «не подтверждено». */
function normalizeDataSource(value: unknown): DataSource {
  return value === 'demo' || value === 'google_ads' ? value : 'unverified'
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function entityStatus(value: unknown): GoogleAdsEntityStatus | null {
  const status = text(value)?.toLowerCase()
  return status === 'enabled' || status === 'paused' || status === 'removed' ? status : null
}

function matchType(value: unknown): GoogleAdsMatchType | null {
  const match = text(value)?.toLowerCase()
  return match === 'broad' || match === 'phrase' || match === 'exact' ? match : null
}

function searchTermStatus(value: unknown): GoogleAdsSearchTermStatus | null {
  const status = text(value)?.toLowerCase()
  return status === 'none' || status === 'added' || status === 'excluded' ? status : null
}

/** Собирает строку frontend-модели из строки backend для заданного разреза. */
function normalizeBreakdownRow(
  row: AnalyticsRowDto,
  groupBy: BreakdownGroup,
): GoogleAdsBreakdownRow {
  const metrics = normalizeAdvertisingMetrics(row.metrics, row.currency_code)
  const key = String(row.key)
  const label = text(row.label)
  const accountId = text(row.ads_account_id)
  const campaignId = text(row.campaign_id)
  const adGroupId = text(row.ad_group_id)
  // ID ключевых слов и тексты фраз повторяются в разных группах, поэтому ключ строки таблицы
  // составной: аккаунт, родители и собственный ключ.
  const entity = {
    id: [accountId, campaignId, adGroupId, key].filter(Boolean).join('|'),
    google_ads_account_id: accountId,
    name: label,
    status: entityStatus(row.status),
    campaign_name: text(row.campaign),
    ad_group_name: text(row.ad_group),
    metrics,
  }
  const geography = {
    google_ads_account_id: accountId,
    country: text(row.country) ?? '',
    region: text(row.region),
    city: text(row.city),
    geo_id: text(row.geo_id),
    metrics,
  }

  switch (groupBy) {
    case 'account':
      return { google_ads_account_id: accountId ?? key, account_name: label ?? key, metrics }
    case 'day':
      return { date: key, currency_code: row.currency_code, metrics }
    case 'campaign':
      return { ...entity, campaign_id: campaignId ?? key, type: text(row.type) }
    case 'ad_group':
      return { ...entity, campaign_id: campaignId, ad_group_id: adGroupId ?? key }
    case 'ad':
      return {
        ...entity,
        // `label` объявления дублирует его ID, заголовок приходит отдельным полем.
        name: text(row.headline) ?? (label === key ? null : label),
        campaign_id: campaignId,
        ad_group_id: adGroupId,
        ad_id: text(row.ad_id) ?? key,
        type: text(row.type),
      }
    case 'keyword':
      return {
        ...entity,
        campaign_id: campaignId,
        ad_group_id: adGroupId,
        keyword_id: text(row.keyword_id) ?? key,
        match_type: matchType(row.match_type),
      }
    case 'search_term':
      return {
        ...entity,
        campaign_id: campaignId,
        ad_group_id: adGroupId,
        keyword_id: text(row.keyword_id) ?? '',
        match_type: matchType(row.match_type),
        privacy_restricted: false,
        search_term_status: searchTermStatus(row.status),
      }
    case 'device':
      return {
        google_ads_account_id: accountId,
        device: (text(row.device) ?? key).toUpperCase(),
        metrics,
      }
    case 'country':
      return { ...geography, country: geography.country || key }
    case 'region':
      return { ...geography, region: geography.region ?? key }
    case 'city':
      return { ...geography, city: geography.city ?? key }
    case 'geography':
      return geography
    default:
      return entity
  }
}

export function normalizeAnalyticsBreakdown(breakdown: AnalyticsBreakdownDto): AnalyticsBreakdown {
  const rows = breakdown.rows ?? []
  return {
    from: breakdown.from,
    to: breakdown.to,
    group_by: breakdown.group_by,
    data_source: normalizeDataSource(breakdown.data_source),
    rows: rows.map((row) => normalizeBreakdownRow(row, breakdown.group_by)),
    pagination: normalizePagination(breakdown.pagination ?? undefined, undefined, rows.length),
    search_terms_may_be_omitted: breakdown.search_terms_may_be_omitted === true,
  }
}

function syncRunStatus(value: unknown): GoogleAdsSyncJob['status'] {
  const status = text(value)?.toLowerCase()
  if (status === 'succeeded' || status === 'success') return 'success'
  if (status === 'failed' || status === 'error') return 'failed'
  return 'running'
}

function syncTrigger(value: unknown): GoogleAdsSyncTrigger | null {
  const trigger = text(value)?.toLowerCase()
  return trigger === 'automatic' ||
    trigger === 'manual' ||
    trigger === 'backfill' ||
    trigger === 'retry'
    ? trigger
    : null
}

export function normalizeSyncJob(run: GoogleAdsSyncRunDto): GoogleAdsSyncJob {
  const status = syncRunStatus(run.status)
  const errorCode = text(run.error_code)
  return {
    id: run.id,
    google_ads_account_id: run.ads_account_id,
    started_at: run.started_at ?? null,
    finished_at: run.finished_at ?? null,
    status,
    trigger_type: syncTrigger(run.trigger_type),
    received: finiteNumber(run.received) ?? finiteNumber(run.rows_processed),
    inserted: finiteNumber(run.inserted),
    updated: finiteNumber(run.updated),
    error: status === 'failed' ? (text(run.error_message) ?? errorCode ?? 'failed') : null,
    error_code: errorCode,
  }
}

export function normalizeSyncError(run: GoogleAdsSyncRunDto): GoogleAdsSyncError {
  const errorCode = text(run.error_code)
  return {
    sync_job_id: run.id,
    google_ads_account_id: run.ads_account_id,
    error: text(run.error_message) ?? errorCode ?? 'failed',
    error_code: errorCode,
    occurred_at: run.finished_at ?? run.started_at ?? null,
  }
}

function accountSyncStatus(value: unknown): GoogleAdsSyncStatus | null {
  const status = text(value)?.toLowerCase()
  if (status === 'succeeded' || status === 'success') return 'success'
  if (status === 'running' || status === 'failed' || status === 'stale') return status
  return null
}

/**
 * Состояние подключения из ответа backend. Если поле не пришло, успешная последняя синхронизация
 * означает рабочий доступ, во всех остальных случаях состояние неизвестно.
 */
function accountConnectionStatus(
  value: unknown,
  syncStatus: GoogleAdsSyncStatus | null,
): GoogleAdsConnectionStatus {
  const status = text(value)?.toLowerCase()
  if (status === 'connected' || status === 'disconnected' || status === 'error') return status
  return syncStatus === 'success' ? 'connected' : 'unknown'
}

export function normalizeGoogleAdsAccount(account: GoogleAdsAccountDto): GoogleAdsAccount {
  const lastSyncStatus = accountSyncStatus(account.last_sync_status)
  return {
    data_source: account.data_source,
    id: account.id,
    tenant_id: account.tenant_id,
    name: account.name,
    google_ads_customer_id: account.google_ads_customer_id,
    currency_code: account.currency_code,
    country_code: account.country_code,
    timezone: text(account.timezone),
    status: account.status,
    connection_status: accountConnectionStatus(account.connection_status, lastSyncStatus),
    connected_at: account.connected_at ?? null,
    last_sync_at: account.last_sync_at ?? null,
    last_sync_status: lastSyncStatus,
    last_sync_error: text(account.last_sync_error),
    created_at: account.created_at,
    updated_at: account.updated_at,
  }
}

function asPositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined
}

function asNonNegativeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

export function parseSuccessEnvelope<T>(payload: unknown): DataEnvelope<T> | ListEnvelope<T> {
  if (!isRecord(payload) || !('data' in payload)) {
    throw new TypeError('API response does not contain a data envelope')
  }

  if (Array.isArray(payload.data)) {
    const envelope = payload as unknown as BackendListEnvelope<T>
    return {
      data: envelope.data,
      meta: normalizePagination(envelope.pagination, envelope.meta, envelope.data.length),
    }
  }

  const envelope = payload as unknown as BackendDataEnvelope<T>
  return { data: envelope.data, meta: normalizeMeta(envelope.meta) }
}

export function parseErrorEnvelope(payload: unknown, fallbackRequestId = ''): ErrorEnvelope {
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {}
  const fieldErrors = isRecord(error.field_errors)
    ? Object.fromEntries(
        Object.entries(error.field_errors).map(([field, messages]) => [
          field,
          Array.isArray(messages)
            ? messages.filter((message): message is string => typeof message === 'string')
            : [],
        ]),
      )
    : {}

  const normalizedError: ErrorBody = {
    code: typeof error.code === 'string' ? error.code : 'HTTP_ERROR',
    message: typeof error.message === 'string' ? error.message : 'Не удалось выполнить запрос',
    field_errors: fieldErrors,
    request_id:
      typeof error.request_id === 'string' && error.request_id
        ? error.request_id
        : fallbackRequestId,
  }

  return { error: normalizedError }
}
