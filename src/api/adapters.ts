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
    conversion_rate: clicks > 0 ? conversions / clicks : null,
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

export function normalizeAnalyticsOverview(overview: AnalyticsOverviewDto): AnalyticsOverview {
  const rows = overview.rows ?? []
  const currencies = [...new Set(rows.map((row) => row.currency_code))]

  return {
    from: overview.from,
    to: overview.to,
    data_source: overview.data_source ?? 'unverified',
    rows: rows.map((row) => ({
      google_ads_account_id: row.key,
      account_name: row.label ?? row.key,
      metrics: normalizeAdvertisingMetrics(row.metrics, row.currency_code),
    })),
    // Backend отдаёт итог строками (сейчас одна строка `all` на валюту), отдельного `totals` нет.
    totals: overview.totals
      ? overview.totals.map((total) => normalizeAdvertisingMetrics(total, total.currency_code))
      : currencies.map((currency) =>
          totalForCurrency(
            rows.filter((row) => row.currency_code === currency),
            currency,
          ),
        ),
  }
}

/**
 * Собирает строку frontend-модели из пары `key`/`label` backend. Атрибуты, которых в ответе
 * разреза нет (аккаунт, статус, тип, родительские ID), остаются `null` до доработки backend.
 */
function normalizeBreakdownRow(
  row: AnalyticsRowDto,
  groupBy: BreakdownGroup,
): GoogleAdsBreakdownRow {
  const metrics = normalizeAdvertisingMetrics(row.metrics, row.currency_code)
  const key = String(row.key)
  const label = row.label ?? null
  const entity = { id: key, google_ads_account_id: null, name: label, status: null, metrics }

  switch (groupBy) {
    case 'account':
      return { google_ads_account_id: key, account_name: label ?? key, metrics }
    case 'day':
      return { date: key, currency_code: row.currency_code, metrics }
    case 'campaign':
      return { ...entity, campaign_id: key, type: null }
    case 'ad_group':
      return { ...entity, campaign_id: null, ad_group_id: key }
    case 'ad':
      // Заголовка объявления в разрезе нет: backend дублирует ID в `label`.
      return {
        ...entity,
        name: label === key ? null : label,
        campaign_id: null,
        ad_group_id: null,
        ad_id: key,
        type: null,
      }
    case 'keyword':
      return { ...entity, campaign_id: null, ad_group_id: null, keyword_id: key, match_type: null }
    case 'search_term':
      return {
        ...entity,
        campaign_id: null,
        ad_group_id: null,
        keyword_id: key,
        match_type: null,
        privacy_restricted: false,
      }
    case 'device':
      return { google_ads_account_id: null, device: key.toUpperCase(), metrics }
    case 'country':
      return {
        google_ads_account_id: null,
        country: key,
        region: null,
        city: null,
        geo_id: null,
        metrics,
      }
    case 'city':
      return {
        google_ads_account_id: null,
        country: '',
        region: null,
        city: key,
        geo_id: null,
        metrics,
      }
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
    data_source: breakdown.data_source ?? 'unverified',
    rows: rows.map((row) => normalizeBreakdownRow(row, breakdown.group_by)),
    pagination: normalizePagination(breakdown.pagination ?? undefined, undefined, rows.length),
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
