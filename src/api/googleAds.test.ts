import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiFileRequest, apiConfig, apiRequest, contentDispositionFileName } from '../services/api'
import {
  normalizeAdvertisingMetrics,
  normalizeGoogleAdsAccount,
  normalizeSyncError,
  normalizeSyncJob,
  normalizeAnalyticsBreakdown,
  normalizeAnalyticsOverview,
  parseErrorEnvelope,
  parseSuccessEnvelope,
  withApiQuery,
} from './adapters'
import { advertisingInvalidationKeys, syncInvalidationKeys } from './mutations'
import { apiRoutes } from './routes'
import type {
  AdvertisingMetricsDto,
  AnalyticsBreakdownDto,
  AnalyticsOverviewDto,
  AnalyticsRowDto,
} from './types'

const metrics = (overrides: AdvertisingMetricsDto = {}): AdvertisingMetricsDto => ({
  google_ads_spend_minor: 12_345,
  impressions: 1_000,
  ad_clicks: 50,
  google_conversions: 5,
  google_conversion_value_minor: 24_690,
  google_ads_roas: 2,
  average_cpc_minor: 247,
  ctr_percent: 5,
  google_ads_cpa_minor: 2_469,
  // Поля старого продукта backend тоже присылает — адаптер их игнорирует.
  ...({ incoming_calls: 3, revenue_minor: 100 } as AdvertisingMetricsDto),
  ...overrides,
})

const row = (
  key: string,
  label: string,
  currency_code = 'EUR',
  overrides = {},
): AnalyticsRowDto => ({
  key,
  label,
  currency_code,
  metrics: metrics(overrides),
})

function installBrowserTransport(response: Response) {
  Object.assign(apiConfig, { baseUrl: '/api/v1' })
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  })
  const fetchMock = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('Google Ads routes and query parameters', () => {
  it('builds and escapes account and entity paths', () => {
    expect(apiRoutes.adsAccounts.detail('account/one')).toBe('/ads-accounts/account%2Fone')
    expect(apiRoutes.googleAds.oauth('account one')).toBe(
      '/google-ads/accounts/account%20one/oauth',
    )
    expect(apiRoutes.analytics.entities('account/one', 'search-terms')).toBe(
      '/analytics/accounts/account%2Fone/entities/search-terms',
    )
  })

  it('converts pagination and serializes backend CSV parameters once', () => {
    const path = withApiQuery('/analytics/breakdown', {
      page: 2,
      per_page: 25,
      ads_account_ids: ['first', 'second'],
      columns: ['spend', 'clicks'],
      from: '2026-09-01',
      empty: '',
      omitted: null,
    })
    const url = new URL(path, 'https://example.test')

    expect(url.searchParams.get('limit')).toBe('25')
    expect(url.searchParams.get('offset')).toBe('25')
    expect(url.searchParams.getAll('ads_account_ids')).toEqual(['first,second'])
    expect(url.searchParams.getAll('columns')).toEqual(['spend,clicks'])
    expect(url.searchParams.get('from')).toBe('2026-09-01')
    expect(url.searchParams.has('empty')).toBe(false)
    expect(url.searchParams.has('omitted')).toBe(false)
  })
})

describe('advertising metric adapters', () => {
  it('translates backend metric names, minor units and percents', () => {
    expect(normalizeAdvertisingMetrics(metrics(), 'EUR')).toEqual({
      spend: { amount: '123.45', currency: 'EUR' },
      impressions: 1_000,
      clicks: 50,
      ctr: 0.05,
      average_cpc: { amount: '2.47', currency: 'EUR' },
      conversions: 5,
      conversion_rate: 0.1,
      cpa: { amount: '24.69', currency: 'EUR' },
      conversion_value: { amount: '246.90', currency: 'EUR' },
      roas: 2,
    })
  })

  it('never throws on missing metrics and marks absent values as null', () => {
    const empty = {
      spend: { amount: '0.00', currency: 'CHF' },
      impressions: 0,
      clicks: 0,
      ctr: null,
      average_cpc: null,
      conversions: 0,
      conversion_rate: null,
      cpa: null,
      conversion_value: null,
      roas: null,
    }
    expect(normalizeAdvertisingMetrics(undefined, 'CHF')).toEqual(empty)
    expect(normalizeAdvertisingMetrics(null, 'CHF')).toEqual(empty)
    expect(normalizeAdvertisingMetrics({}, 'CHF')).toEqual(empty)
  })

  it('keeps metrics the ad_group and device breakdowns omit as null', () => {
    const result = normalizeAdvertisingMetrics(
      {
        google_ads_spend_minor: 500,
        impressions: 100,
        ad_clicks: 10,
        google_conversions: 2,
        ctr_percent: 10,
      },
      'EUR',
    )
    expect(result).toMatchObject({
      spend: { amount: '5.00', currency: 'EUR' },
      average_cpc: null,
      cpa: null,
      roas: null,
      conversion_rate: 0.2,
    })
  })

  it('uses the backend conversion rate and falls back to conversions / clicks', () => {
    expect(
      normalizeAdvertisingMetrics(metrics({ conversion_rate: 0.25 }), 'EUR').conversion_rate,
    ).toBe(0.25)
    expect(normalizeAdvertisingMetrics(metrics(), 'EUR').conversion_rate).toBe(0.1)
    expect(
      normalizeAdvertisingMetrics(metrics({ ad_clicks: 0, conversion_rate: 0 }), 'EUR')
        .conversion_rate,
    ).toBeNull()
  })

  it('reads overview totals from backend total rows', () => {
    const source: AnalyticsOverviewDto = {
      from: '2026-09-01',
      to: '2026-09-15',
      data_source: 'all',
      rows: [{ ...row('acc-1', 'Account one'), ads_account_id: 'acc-1' }],
      totals: [row('all', 'All', 'EUR'), row('all', 'All', 'CHF', { google_ads_spend_minor: 500 })],
    }

    const result = normalizeAnalyticsOverview(source)
    expect(result.data_source).toBe('unverified')
    expect(result.rows[0]).toMatchObject({
      google_ads_account_id: 'acc-1',
      account_name: 'Account one',
    })
    expect(result.totals.map((total) => total.spend)).toEqual([
      { amount: '123.45', currency: 'EUR' },
      { amount: '5.00', currency: 'CHF' },
    ])
    expect(result.totals[0]).toMatchObject({
      clicks: 50,
      ctr: 0.05,
      average_cpc: { amount: '2.47', currency: 'EUR' },
      cpa: { amount: '24.69', currency: 'EUR' },
      conversion_value: { amount: '246.90', currency: 'EUR' },
      roas: 2,
    })
  })

  it('builds overview totals from account rows when totals are absent', () => {
    const result = normalizeAnalyticsOverview({
      from: '2026-09-01',
      to: '2026-09-15',
      rows: [row('acc-1', 'One'), row('acc-2', 'Two'), row('acc-3', 'Three', 'CHF')],
    })
    expect(result.totals.map((total) => total.spend)).toEqual([
      { amount: '246.90', currency: 'EUR' },
      { amount: '123.45', currency: 'CHF' },
    ])
  })

  it('accepts a successful empty overview', () => {
    const empty = { from: '2026-08-18T00:00:00Z', to: '2026-09-17T00:00:00Z' }
    expect(normalizeAnalyticsOverview({ ...empty, rows: [] })).toMatchObject({
      rows: [],
      totals: [],
      data_source: 'unverified',
    })
    expect(normalizeAnalyticsOverview({ ...empty, rows: null, totals: null }).totals).toEqual([])
  })

  it('builds frontend rows with entity attributes for every breakdown group', () => {
    const breakdown = (group_by: AnalyticsBreakdownDto['group_by'], rows: AnalyticsRowDto[]) =>
      normalizeAnalyticsBreakdown({ from: '2026-09-01', to: '2026-09-15', group_by, rows }).rows
    const attributes = { ads_account_id: 'acc-1', status: 'ENABLED' }

    expect(
      breakdown('account', [{ ...row('acc-1', 'Account one'), ...attributes }])[0],
    ).toMatchObject({ google_ads_account_id: 'acc-1', account_name: 'Account one' })
    expect(breakdown('day', [row('2026-09-02', '2026-09-02')])[0]).toMatchObject({
      date: '2026-09-02',
      currency_code: 'EUR',
    })
    expect(
      breakdown('campaign', [
        { ...row('111', 'Brand'), ...attributes, campaign_id: '111', type: 'SEARCH' },
      ])[0],
    ).toMatchObject({
      id: 'acc-1|111|111',
      google_ads_account_id: 'acc-1',
      campaign_id: '111',
      name: 'Brand',
      status: 'enabled',
      type: 'SEARCH',
    })
    expect(
      breakdown('ad_group', [
        {
          ...row('222', 'Group'),
          ...attributes,
          status: 'PAUSED',
          campaign_id: '111',
          ad_group_id: '222',
        },
      ])[0],
    ).toMatchObject({ ad_group_id: '222', campaign_id: '111', name: 'Group', status: 'paused' })
    expect(
      breakdown('ad', [
        {
          ...row('333', '333'),
          ...attributes,
          campaign_id: '111',
          ad_group_id: '222',
          ad_id: '333',
          headline: 'Buy now',
          type: 'RESPONSIVE_SEARCH_AD',
        },
      ])[0],
    ).toMatchObject({
      ad_id: '333',
      ad_group_id: '222',
      campaign_id: '111',
      name: 'Buy now',
      type: 'RESPONSIVE_SEARCH_AD',
    })
    expect(breakdown('ad', [row('333', '333')])[0]).toMatchObject({ ad_id: '333', name: null })

    // Один и тот же keyword_id в разных группах даёт разные ключи строк.
    const keywords = breakdown('keyword', [
      {
        ...row('900', 'shoes'),
        ...attributes,
        ad_group_id: '222',
        keyword_id: '900',
        match_type: 'PHRASE',
      },
      {
        ...row('900', 'shoes'),
        ...attributes,
        ad_group_id: '223',
        keyword_id: '900',
        match_type: 'EXACT',
      },
    ])
    expect(keywords[0]).toMatchObject({ keyword_id: '900', match_type: 'phrase', name: 'shoes' })

    // Названия родителей приходят в строке; пустое или отсутствующее название — `null`.
    const named = breakdown('keyword', [
      {
        ...row('900', 'shoes'),
        campaign_id: '111',
        campaign: 'Brand',
        ad_group_id: '222',
        ad_group: 'Shoes',
      },
      { ...row('901', 'boots'), campaign_id: '111', campaign: '', ad_group_id: '223' },
    ])
    expect(named[0]).toMatchObject({ campaign_name: 'Brand', ad_group_name: 'Shoes' })
    expect(named[1]).toMatchObject({ campaign_name: null, ad_group_name: null })
    expect(new Set(keywords.map((keyword) => ('id' in keyword ? keyword.id : ''))).size).toBe(2)

    expect(
      breakdown('search_term', [
        { ...row('buy shoes', 'buy shoes'), ...attributes, status: 'NONE', match_type: 'EXACT' },
      ])[0],
    ).toMatchObject({
      name: 'buy shoes',
      status: null,
      search_term_status: 'none',
      match_type: 'exact',
      privacy_restricted: false,
    })
    expect(
      breakdown('search_term', [{ ...row('buy shoes', 'buy shoes'), status: 'EXCLUDED' }])[0],
    ).toMatchObject({ search_term_status: 'excluded' })
    expect(
      breakdown('device', [{ ...row('MOBILE', 'MOBILE'), ...attributes, device: 'MOBILE' }])[0],
    ).toMatchObject({ google_ads_account_id: 'acc-1', device: 'MOBILE' })
    expect(breakdown('device', [row('mobile', 'mobile')])[0]).toMatchObject({ device: 'MOBILE' })

    const geo = { country: 'DE', region: 'Berlin', city: 'Berlin', geo_id: '1003854' }
    expect(
      breakdown('geography', [{ ...row('1003854', 'Berlin'), ...attributes, ...geo }])[0],
    ).toMatchObject({ google_ads_account_id: 'acc-1', ...geo })
    expect(breakdown('country', [row('DE', 'DE')])[0]).toMatchObject({ country: 'DE', city: null })
    expect(breakdown('region', [row('Bayern', 'Bayern')])[0]).toMatchObject({ region: 'Bayern' })
    expect(breakdown('city', [row('Berlin', 'Berlin')])[0]).toMatchObject({ city: 'Berlin' })
  })

  it('normalizes breakdown pagination and data source', () => {
    const result = normalizeAnalyticsBreakdown({
      from: '2026-09-01',
      to: '2026-09-15',
      group_by: 'campaign',
      data_source: 'google_ads',
      rows: [row('1', 'One'), row('2', 'Two')],
      pagination: { limit: 2, offset: 2, total: 17 },
    })
    expect(result.data_source).toBe('google_ads')
    expect(result.pagination).toMatchObject({ page: 2, per_page: 2, total: 17, from: 3, to: 4 })

    const bare = normalizeAnalyticsBreakdown({
      from: '2026-09-01',
      to: '2026-09-15',
      group_by: 'campaign',
      data_source: 'all',
      rows: null,
    })
    expect(bare.rows).toEqual([])
    expect(bare.data_source).toBe('unverified')
    expect(bare.pagination.total).toBeUndefined()
  })
})

describe('account and sync adapters', () => {
  const account = {
    data_source: 'google_ads' as const,
    id: 'acc-1',
    tenant_id: 'tenant-1',
    name: 'Account one',
    google_ads_customer_id: '1234567890',
    currency_code: 'EUR',
    country_code: 'DE',
    status: 'active' as const,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  }

  it('maps the backend sync status and infers the connection only from a successful sync', () => {
    expect(
      normalizeGoogleAdsAccount({
        ...account,
        last_sync_at: '2026-12-09T08:00:00Z',
        last_sync_status: 'succeeded',
        last_sync_error: null,
      }),
    ).toMatchObject({
      last_sync_status: 'success',
      connection_status: 'connected',
      timezone: null,
      connected_at: null,
    })
    expect(
      normalizeGoogleAdsAccount({
        ...account,
        last_sync_status: 'failed',
        last_sync_error: 'boom',
      }),
    ).toMatchObject({
      last_sync_status: 'failed',
      connection_status: 'unknown',
      last_sync_error: 'boom',
    })
    expect(normalizeGoogleAdsAccount(account)).toMatchObject({
      last_sync_status: null,
      last_sync_at: null,
      connection_status: 'unknown',
    })
  })

  it('keeps the connection status when the backend provides it', () => {
    expect(
      normalizeGoogleAdsAccount({
        ...account,
        connection_status: 'disconnected',
        last_sync_status: 'succeeded',
        timezone: 'Europe/Berlin',
        connected_at: '2026-12-01T10:00:00Z',
      }),
    ).toMatchObject({
      connection_status: 'disconnected',
      timezone: 'Europe/Berlin',
      connected_at: '2026-12-01T10:00:00Z',
    })
    expect(
      normalizeGoogleAdsAccount({ ...account, connection_status: 'connected', timezone: null }),
    ).toMatchObject({ connection_status: 'connected', timezone: null, connected_at: null })
  })

  it('normalizes sync runs and errors from the backend format', () => {
    const run = {
      id: 'run-1',
      ads_account_id: 'acc-1',
      status: 'succeeded',
      sync_kind: 'incremental',
      trigger_type: 'automatic',
      started_at: '2026-12-09T08:00:00Z',
      finished_at: '2026-12-09T08:03:00Z',
      rows_processed: 1200,
      received: 1200,
      inserted: 50,
      updated: 1150,
      error_code: null,
      error_message: null,
    }
    expect(normalizeSyncJob(run)).toEqual({
      id: 'run-1',
      google_ads_account_id: 'acc-1',
      started_at: '2026-12-09T08:00:00Z',
      finished_at: '2026-12-09T08:03:00Z',
      status: 'success',
      trigger_type: 'automatic',
      received: 1200,
      inserted: 50,
      updated: 1150,
      error: null,
      error_code: null,
    })

    const failed = {
      ...run,
      status: 'failed',
      trigger_type: 'manual',
      error_code: 'GOOGLE_ADS_SYNC_FAILED',
      error_message: 'quota exhausted',
    }
    expect(normalizeSyncJob(failed)).toMatchObject({
      status: 'failed',
      trigger_type: 'manual',
      error: 'quota exhausted',
      error_code: 'GOOGLE_ADS_SYNC_FAILED',
    })
    expect(normalizeSyncError(failed)).toEqual({
      sync_job_id: 'run-1',
      google_ads_account_id: 'acc-1',
      error: 'quota exhausted',
      error_code: 'GOOGLE_ADS_SYNC_FAILED',
      occurred_at: '2026-12-09T08:03:00Z',
    })
    expect(
      normalizeSyncJob({ ...run, status: 'queued', finished_at: null, trigger_type: 'cron' }),
    ).toMatchObject({ status: 'running', finished_at: null, trigger_type: null })

    // Старый запуск: счётчики вставок и обновлений и время начала неизвестны.
    const legacy = normalizeSyncJob({
      ...run,
      started_at: null,
      received: null,
      inserted: null,
      updated: null,
    })
    expect(legacy).toMatchObject({
      started_at: null,
      received: 1200,
      inserted: null,
      updated: null,
    })
    expect(
      normalizeSyncError({ ...failed, started_at: null, finished_at: null }).occurred_at,
    ).toBeNull()
  })

  it('passes the search term privacy notice through the breakdown', () => {
    const base = {
      from: '2026-09-01',
      to: '2026-09-15',
      group_by: 'search_term' as const,
      rows: [],
    }
    expect(
      normalizeAnalyticsBreakdown({ ...base, search_terms_may_be_omitted: true })
        .search_terms_may_be_omitted,
    ).toBe(true)
    expect(normalizeAnalyticsBreakdown(base).search_terms_may_be_omitted).toBe(false)
  })
})

describe('envelopes, files and mutation invalidation', () => {
  it('normalizes ordinary list and error envelopes', () => {
    expect(
      parseSuccessEnvelope({
        data: [{ id: 'one' }],
        pagination: { limit: 20, offset: 20, total: 41 },
      }),
    ).toEqual({
      data: [{ id: 'one' }],
      meta: { hidden_fields: [], page: 2, per_page: 20, total: 41, from: 21, to: 21 },
    })
    expect(
      parseErrorEnvelope({ error: { code: 'INVALID', message: 'Bad', request_id: 'request-1' } }),
    ).toEqual({
      error: { code: 'INVALID', message: 'Bad', request_id: 'request-1', field_errors: {} },
    })
    expect(
      parseErrorEnvelope(
        { error: { code: 'INVALID', message: 'Bad', field_errors: { name: ['Required'] } } },
        'header-id',
      ).error,
    ).toMatchObject({ request_id: 'header-id', field_errors: { name: ['Required'] } })
  })

  it('extracts regular and RFC 5987 export filenames', () => {
    expect(contentDispositionFileName('attachment; filename="report.csv"')).toBe('report.csv')
    expect(contentDispositionFileName("attachment; filename*=UTF-8''Google%20Ads.xlsx")).toBe(
      'Google Ads.xlsx',
    )
    expect(contentDispositionFileName(null)).toBeNull()
  })

  it('downloads a binary export through the authenticated transport', async () => {
    const fetchMock = installBrowserTransport(
      new Response('account,spend\nOne,12345', {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="google-ads.csv"',
        },
      }),
    )

    const file = await apiFileRequest('/analytics/export?format=csv')
    expect(file.fileName).toBe('google-ads.csv')
    expect(file.contentType).toContain('text/csv')
    expect(await file.blob.text()).toContain('One,12345')
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(new Headers(request.headers).get('accept')).toBe('*/*')
  })

  it('gives file exports a longer timeout than ordinary requests', async () => {
    const delays: number[] = []
    const stubTransport = (response: Response) => {
      Object.assign(apiConfig, { baseUrl: '/api/v1' })
      vi.stubGlobal('window', {
        setTimeout: (handler: () => void, delay: number) => {
          delays.push(delay)
          return globalThis.setTimeout(handler, delay)
        },
        clearTimeout: globalThis.clearTimeout,
      })
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    }

    stubTransport(new Response('a,b', { headers: { 'content-type': 'text/csv' } }))
    await apiFileRequest('/analytics/export?format=csv')
    stubTransport(Response.json({ data: [] }))
    await apiRequest('/ads-accounts')

    expect(delays).toEqual([apiConfig.fileTimeout, apiConfig.timeout])
    expect(apiConfig.fileTimeout).toBeGreaterThan(apiConfig.timeout)
  })

  it('handles 204 and binary API errors through the common envelope parser', async () => {
    installBrowserTransport(new Response(null, { status: 204 }))
    await expect(apiRequest('/ads-accounts/account-1', { method: 'DELETE' })).resolves.toEqual({
      data: undefined,
      meta: { hidden_fields: [] },
    })

    installBrowserTransport(
      Response.json(
        { error: { code: 'RATE_LIMITED', message: 'Wait', request_id: 'request-429' } },
        { status: 429, headers: { 'retry-after': '2' } },
      ),
    )
    await expect(apiFileRequest('/analytics/export?format=xlsx')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      requestId: 'request-429',
      retryAfterMs: 2_000,
    })
  })

  it.each([403, 422, 500])('normalizes HTTP %s without a data fallback', async (status) => {
    installBrowserTransport(
      Response.json(
        {
          error: {
            code: `ERROR_${status}`,
            message: 'Request failed',
            request_id: `request-${status}`,
            field_errors: status === 422 ? { name: ['Required'] } : {},
          },
        },
        { status },
      ),
    )

    await expect(apiRequest('/ads-accounts')).rejects.toMatchObject({
      status,
      code: `ERROR_${status}`,
      requestId: `request-${status}`,
      fieldErrors: status === 422 ? { name: ['Required'] } : {},
    })
  })

  it('invalidates account data precisely and adds sync history for sync writes', () => {
    expect(advertisingInvalidationKeys('account-1')).toEqual([
      ['ads-accounts'],
      ['analytics-overview'],
      ['analytics-breakdown'],
      ['google-ads-entities'],
      ['ads-accounts', 'detail', 'account-1'],
      ['google-ads-connections', 'detail', 'account-1'],
    ])
    expect(advertisingInvalidationKeys()).not.toContainEqual([
      'google-ads-connections',
      'detail',
      'account-1',
    ])
    expect(syncInvalidationKeys('account-1')).toContainEqual(['google-ads-sync-jobs'])
    expect(syncInvalidationKeys('account-1')).toContainEqual(['google-ads-sync-errors'])
  })
})
