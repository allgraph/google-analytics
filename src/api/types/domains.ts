import type {
  BreakdownGroup,
  CurrencyCode,
  DataSource,
  EntityId,
  IsoDate,
  IsoDateTime,
  Money,
  NullableMetric,
  RoleCode,
} from './common.js'
import type { PaginationMeta } from './envelopes.js'

export interface AuthSession {
  user_id: EntityId
  tenant_id: EntityId
  role: RoleCode
  token_type: string
  access_token: string
  access_expires_at: IsoDateTime
  refresh_token: string
  refresh_expires_at: IsoDateTime
}

export interface CurrentUser {
  user_id: EntityId
  tenant_id: EntityId
  membership_id: EntityId
  role: RoleCode
  site_ids: EntityId[] | null
  project_ids: EntityId[] | null
  issued_at: IsoDateTime
  expires_at: IsoDateTime
}

/** Запись журнала аудита (`/auth/audit-logs`). */
export interface AuditLogEntry {
  id: EntityId
  tenant_id: EntityId
  actor_user_id: EntityId | null
  /** Код действия, например `auth.login` или `http.post`. */
  action: string
  resource_type: string | null
  resource_id: string | null
  ip_address: string | null
  user_agent: string | null
  metadata: Record<string, unknown> | null
  occurred_at: IsoDateTime
}

export type GoogleAdsAccountStatus = 'active' | 'inactive'
/** `unknown` — backend не сообщил состояние подключения и его нельзя вывести из синхронизации. */
export type GoogleAdsConnectionStatus = 'connected' | 'disconnected' | 'error' | 'unknown'
export type GoogleAdsSyncStatus = 'success' | 'running' | 'failed' | 'stale'
export type GoogleAdsEntityStatus = 'enabled' | 'paused' | 'removed'
export type GoogleAdsMatchType = 'broad' | 'phrase' | 'exact'
/** Статус поисковой фразы в Google Ads: не добавлена, добавлена как ключ, исключена. */
export type GoogleAdsSearchTermStatus = 'none' | 'added' | 'excluded'

export interface GoogleAdsAccount {
  data_source: DataSource
  id: EntityId
  tenant_id: EntityId
  name: string
  google_ads_customer_id: string
  currency_code: CurrencyCode
  country_code: string
  timezone: string | null
  status: GoogleAdsAccountStatus
  connection_status: GoogleAdsConnectionStatus
  connected_at: IsoDateTime | null
  last_sync_at: IsoDateTime | null
  last_sync_status: GoogleAdsSyncStatus | null
  last_sync_error: string | null
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

/**
 * Аккаунт в том виде, в каком его отдаёт backend. `connection_status` принимает `connected`,
 * `disconnected` или `error`; неизвестные `timezone` и `connected_at` равны `null`;
 * `last_sync_status` приходит как `succeeded` / `failed`.
 */
export interface GoogleAdsAccountDto {
  data_source: DataSource
  id: EntityId
  tenant_id: EntityId
  name: string
  google_ads_customer_id: string
  currency_code: CurrencyCode
  country_code: string
  status: GoogleAdsAccountStatus
  timezone?: string | null
  connection_status?: string | null
  connected_at?: IsoDateTime | null
  last_sync_at?: IsoDateTime | null
  last_sync_status?: string | null
  last_sync_error?: string | null
  created_at: IsoDateTime
  updated_at: IsoDateTime
}

/**
 * Метрики ровно в том виде, в каком их отдаёт backend (`/analytics/overview`, `/analytics/breakdown`).
 * Любое поле может отсутствовать: набор зависит от разреза. Денежные значения — в minor units.
 */
export interface AdvertisingMetricsDto {
  google_ads_spend_minor?: number | null
  impressions?: number | null
  ad_clicks?: number | null
  google_conversions?: number | null
  google_conversion_value_minor?: number | null
  google_ads_roas?: number | null
  average_cpc_minor?: number | null
  /** Проценты (0–100), а не доля. */
  ctr_percent?: number | null
  google_ads_cpa_minor?: number | null
  /** Доля (0–1): конверсии / клики. */
  conversion_rate?: number | null
}

export interface AdvertisingMetrics {
  spend: Money
  impressions: number
  clicks: number
  /** Доля (0–1); `null` при нулевом знаменателе или отсутствии поля. */
  ctr: NullableMetric
  average_cpc: Money | null
  conversions: number
  /** Доля (0–1): конверсии / клики. */
  conversion_rate: NullableMetric
  cpa: Money | null
  conversion_value: Money | null
  roas: NullableMetric
}

/**
 * Строка аналитики backend: измерение задано парой `key`/`label`, валюта — на уровне строки.
 * Атрибуты сущности приходят только в тех разрезах, где они применимы.
 */
export interface AnalyticsRowDto {
  key: string
  label?: string | null
  currency_code: CurrencyCode
  metrics?: AdvertisingMetricsDto | null
  ads_account_id?: EntityId | null
  /** `ENABLED` / `PAUSED` / `REMOVED`; у поисковых фраз — `NONE` / `ADDED` / `EXCLUDED`. */
  status?: string | null
  type?: string | null
  /** `BROAD` / `PHRASE` / `EXACT`. */
  match_type?: string | null
  campaign_id?: string | null
  /** Название кампании. */
  campaign?: string | null
  ad_group_id?: string | null
  /** Название группы объявлений. */
  ad_group?: string | null
  ad_id?: string | null
  keyword_id?: string | null
  headline?: string | null
  device?: string | null
  country?: string | null
  region?: string | null
  city?: string | null
  geo_id?: string | null
}

interface GoogleAdsEntityIdentity {
  id: string
  /** `null`, если backend не указал аккаунт строки. */
  google_ads_account_id: EntityId | null
  name: string | null
  status: GoogleAdsEntityStatus | null
}

export interface GoogleAdsEntity extends GoogleAdsEntityIdentity {
  campaign_id?: string | null
  campaign_name?: string | null
  ad_group_id?: string | null
  ad_group_name?: string | null
  ad_id?: string
  keyword_id?: string
  type?: string | null
  match_type?: GoogleAdsMatchType | null
  privacy_restricted?: boolean
  search_term_status?: GoogleAdsSearchTermStatus | null
  metrics: AdvertisingMetrics
}

export interface GoogleAdsCampaign extends GoogleAdsEntity {
  campaign_id: string
  type: string | null
}

export interface GoogleAdsAdGroup extends GoogleAdsEntity {
  campaign_id: string | null
  ad_group_id: string
}

export interface GoogleAdsAd extends GoogleAdsEntity {
  campaign_id: string | null
  ad_group_id: string | null
  ad_id: string
  type: string | null
}

export interface GoogleAdsKeyword extends GoogleAdsEntity {
  campaign_id: string | null
  ad_group_id: string | null
  keyword_id: string
  match_type: GoogleAdsMatchType | null
}

export interface GoogleAdsSearchTerm extends GoogleAdsEntity {
  campaign_id: string | null
  ad_group_id: string | null
  keyword_id: string
  match_type: GoogleAdsMatchType | null
  privacy_restricted: boolean
  search_term_status: GoogleAdsSearchTermStatus | null
}

export interface GoogleAdsDimension {
  google_ads_account_id: EntityId | null
  device?: string
  country?: string
  region?: string | null
  city?: string | null
  geo_id?: string | null
  metrics: AdvertisingMetrics
}

export interface GoogleAdsGeoRow extends GoogleAdsDimension {
  country: string
  region: string | null
  city: string | null
  geo_id: string | null
}

export interface GoogleAdsDeviceRow extends GoogleAdsDimension {
  device: string
}

export interface AnalyticsOverviewRow {
  google_ads_account_id: EntityId
  account_name: string
  metrics: AdvertisingMetrics
}

export type AnalyticsMetricTotal = AdvertisingMetrics

export interface AnalyticsOverviewDto {
  from: IsoDate
  to: IsoDate
  /** `demo` / `google_ads` / `unverified`, либо `all` для смешанной выборки. */
  data_source?: string | null
  rows?: AnalyticsRowDto[] | null
  /** Итоги по валютам в том же виде, что и строки: `{ key: 'all', currency_code, metrics }`. */
  totals?: AnalyticsRowDto[] | null
}

export interface AnalyticsOverview {
  from: IsoDate
  to: IsoDate
  data_source: DataSource
  rows: AnalyticsOverviewRow[]
  totals: AnalyticsMetricTotal[]
}

export interface GoogleAdsDayRow {
  date: IsoDate
  currency_code: CurrencyCode
  metrics: AdvertisingMetrics
}

export type GoogleAdsBreakdownRow =
  AnalyticsOverviewRow | GoogleAdsEntity | GoogleAdsDimension | GoogleAdsDayRow

export interface AnalyticsBreakdownDto {
  from: IsoDate
  to: IsoDate
  group_by: BreakdownGroup
  /** `demo` / `google_ads` / `unverified`, либо `all` для смешанной выборки. */
  data_source?: string | null
  rows?: AnalyticsRowDto[] | null
  pagination?: { limit: number; offset: number; total?: number } | null
  /** Google может не отдавать часть поисковых запросов по правилам конфиденциальности. */
  search_terms_may_be_omitted?: boolean | null
}

export interface AnalyticsBreakdown {
  from: IsoDate
  to: IsoDate
  group_by: BreakdownGroup
  data_source: DataSource
  rows: GoogleAdsBreakdownRow[]
  pagination: PaginationMeta
  search_terms_may_be_omitted: boolean
}

export interface GoogleAdsConnection {
  ads_account_id: EntityId
  connected: boolean
  status: GoogleAdsConnectionStatus
}

export interface GoogleAdsOAuthStart {
  authorization_url: string
}

export interface GoogleAdsOAuthCallback {
  connected: true
  ads_account_id: EntityId
}

export type GoogleAdsSyncTrigger = 'automatic' | 'manual' | 'backfill' | 'retry'

/** Запуск синхронизации в формате backend (`/google-ads/sync-jobs`, `/google-ads/sync-errors`). */
export interface GoogleAdsSyncRunDto {
  id: EntityId
  ads_account_id: EntityId
  /** `succeeded`, `failed` или незавершённое состояние. */
  status: string
  sync_kind?: string | null
  trigger_type?: string | null
  /** `null`, если старый сборщик не сохранил время начала. */
  started_at: IsoDateTime | null
  finished_at?: IsoDateTime | null
  window_start?: IsoDateTime | null
  window_end?: IsoDateTime | null
  rows_processed?: number | null
  /** Получено записей; `inserted` и `updated` у старых запусков равны `null`. */
  received?: number | null
  inserted?: number | null
  updated?: number | null
  error_code?: string | null
  error_message?: string | null
}

export interface GoogleAdsSyncJob {
  id: EntityId
  google_ads_account_id: EntityId
  started_at: IsoDateTime | null
  finished_at: IsoDateTime | null
  status: 'running' | 'success' | 'failed'
  trigger_type: GoogleAdsSyncTrigger | null
  /** Счётчики записей; `null` — значение неизвестно (старые запуски). */
  received: number | null
  inserted: number | null
  updated: number | null
  error: string | null
  error_code: string | null
}

export interface GoogleAdsSyncError {
  sync_job_id: EntityId
  google_ads_account_id: EntityId
  error: string
  error_code: string | null
  occurred_at: IsoDateTime | null
}

/** Действующие настройки системы (`/settings/system`). Backend отдаёт их только на чтение. */
export interface SystemSettings {
  sync?: {
    backend_enabled?: boolean
    backend_interval_seconds?: number
    backend_overlap_seconds?: number
    backend_reconcile_interval_seconds?: number
    collector_interval_managed_externally?: boolean
    collector_overlap_seconds?: number
    history_days?: number
  }
  retry?: { collector_batch_max_attempts?: number; job_max_attempts?: number }
  backups?: { managed_externally?: boolean }
  alerts?: { enabled?: boolean; telegram_configured?: boolean }
}
