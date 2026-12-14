import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  AnalyticsBreakdownDto,
  AnalyticsOverviewDto,
  BackendDataEnvelope,
  BackendListEnvelope,
  GoogleAdsAccount,
  GoogleAdsConnection,
  GoogleAdsOAuthStart,
  GoogleAdsSyncRunDto,
} from '../src/api/types/index.js'
import { createMockDatabase } from './data.js'
import { createMockMiddleware } from './server.js'

const servers: Server[] = []
const anchor = new Date('2026-09-15T10:00:00Z')

async function start(scenario: Parameters<typeof createMockMiddleware>[0]) {
  const middleware = createMockMiddleware(scenario, anchor)
  const server = createServer((req, res) =>
    middleware(req, res, () => {
      res.writeHead(404)
      res.end()
    }),
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Mock test server has no TCP address')
  return `http://127.0.0.1:${address.port}`
}

async function login(base: string) {
  const response = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tenant_id: '00000000-0000-4001-8000-000000000001',
      email: 'administrator@local.mock',
      password: 'local-mock-only',
    }),
  })
  const payload = (await response.json()) as { data: { access_token: string } }
  return { Authorization: `Bearer ${payload.data.access_token}` }
}

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          ),
      ),
  )
})

describe('local Google Ads fixtures', () => {
  it('passes non-API routes through to Vite', async () => {
    const base = await start('full')
    const response = await fetch(base)
    expect(response.status).toBe(404)
    expect(response.headers.get('x-adcalltrack-data-source')).toBeNull()
  })

  it('generates ten accounts, a year of metrics and required edge cases', () => {
    const db = createMockDatabase(anchor)
    expect(db.accounts).toHaveLength(10)
    expect(db.dailyMetrics).toHaveLength(3650)
    expect(new Set(db.accounts.map((account) => account.currency_code))).toEqual(
      new Set(['EUR', 'CHF']),
    )
    expect(db.searchTerms.some((term) => term.privacy_restricted && term.name === null)).toBe(true)
    expect(db.dailyMetrics.some((metric) => metric.clicks === 0 && metric.cpa_minor === null)).toBe(
      true,
    )
    expect(new Set(db.accounts.map((account) => account.last_sync_status))).toEqual(
      new Set(['success', 'running', 'stale', 'failed']),
    )
  })

  it('supports authentication, account aggregation, filters and drill-down', async () => {
    const base = await start('full')
    const headers = await login(base)
    const accountsResponse = await fetch(`${base}/api/v1/ads-accounts?limit=100&offset=0`, {
      headers,
    })
    const accounts = (await accountsResponse.json()) as BackendListEnvelope<GoogleAdsAccount>
    expect(accounts.pagination?.total).toBe(10)

    const overviewResponse = await fetch(
      `${base}/api/v1/analytics/overview?from=2026-09-09&to=2026-09-15`,
      { headers },
    )
    const overview = (await overviewResponse.json()) as BackendDataEnvelope<AnalyticsOverviewDto>
    // Формат настоящего backend: строки по аккаунтам и итоги `all` по валютам в виде строк.
    const overviewRows = overview.data.rows ?? []
    const overviewTotals = overview.data.totals ?? []
    expect(overviewRows).toHaveLength(10)
    expect(overviewRows.every((row) => row.ads_account_id === row.key)).toBe(true)
    expect(overviewTotals.map((row) => row.key)).toEqual(['all', 'all'])
    expect(new Set(overviewTotals.map((row) => row.currency_code))).toEqual(new Set(['EUR', 'CHF']))
    for (const total of overviewTotals) {
      expect(total.metrics?.google_ads_spend_minor).toBe(
        overviewRows
          .filter((row) => row.currency_code === total.currency_code)
          .reduce((sum, row) => sum + Number(row.metrics?.google_ads_spend_minor), 0),
      )
    }
    for (const row of overviewRows) {
      const metrics = row.metrics ?? {}
      expect(Object.keys(metrics)).toEqual(
        expect.arrayContaining([
          'google_ads_spend_minor',
          'ad_clicks',
          'google_conversions',
          'google_conversion_value_minor',
          'google_ads_roas',
          'ctr_percent',
          'conversion_rate',
        ]),
      )
      expect(metrics).not.toHaveProperty('spend_minor')
      expect(metrics.ctr_percent).toBeCloseTo(
        (Number(metrics.ad_clicks) / Number(metrics.impressions)) * 100,
      )
    }

    const entityResponse = await fetch(
      `${base}/api/v1/analytics/accounts/${accounts.data[0].id}/entities/campaigns?limit=2&offset=0&sort=clicks&order=desc`,
      { headers },
    )
    const entities = (await entityResponse.json()) as BackendListEnvelope<{
      metrics: { spend_minor: number; impressions: number; clicks: number; ctr: number }
    }>
    expect(entities.data).toHaveLength(2)
    expect(entities.pagination?.total).toBe(3)
    for (const entity of entities.data) {
      expect(Number.isInteger(entity.metrics.spend_minor)).toBe(true)
      expect(Number.isInteger(entity.metrics.impressions)).toBe(true)
      expect(Number.isInteger(entity.metrics.clicks)).toBe(true)
      expect(entity.metrics.ctr).toBeCloseTo(entity.metrics.clicks / entity.metrics.impressions)
    }

    const devicesResponse = await fetch(
      `${base}/api/v1/analytics/accounts/${accounts.data[0].id}/entities/devices?device=MOBILE`,
      { headers },
    )
    const devices = (await devicesResponse.json()) as BackendListEnvelope<{ device: string }>
    expect(devices.data.every((row) => row.device === 'MOBILE')).toBe(true)

    const breakdownData = async (query: string) => {
      const response = await fetch(`${base}/api/v1/analytics/breakdown?${query}`, { headers })
      const body = (await response.json()) as BackendDataEnvelope<AnalyticsBreakdownDto>
      return body.data
    }
    const breakdownRows = async (query: string) => (await breakdownData(query)).rows ?? []
    const spend = (row: { metrics?: { google_ads_spend_minor?: number | null } | null }) =>
      Number(row.metrics?.google_ads_spend_minor)

    const dimensionBase = `from=2026-09-09&to=2026-09-15&ads_account_ids=${accounts.data[0].id}`
    const allDevices = await breakdownRows(`${dimensionBase}&group_by=device&limit=100`)
    expect(allDevices.map((row) => row.key)).toEqual(['DESKTOP', 'MOBILE', 'TABLET', 'OTHER'])
    expect(allDevices.every((row) => row.ads_account_id === accounts.data[0].id)).toBe(true)

    const campaignDevices = await breakdownRows(
      `${dimensionBase}&group_by=device&campaign_id=1001&limit=100`,
    )
    const groupDevices = await breakdownRows(
      `${dimensionBase}&group_by=device&campaign_id=1001&ad_group_id=10011&limit=100`,
    )
    expect(spend(campaignDevices[0])).toBeLessThan(spend(allDevices[0]))
    expect(spend(groupDevices[0])).toBeLessThan(spend(campaignDevices[0]))

    const campaigns = await breakdownData(`${dimensionBase}&group_by=campaign&limit=2&offset=1`)
    expect(campaigns.data_source).toBe('demo')
    expect(campaigns.pagination).toEqual({ limit: 2, offset: 1, total: 3 })
    expect(campaigns.rows).toHaveLength(2)
    expect(campaigns.rows?.[0]).toMatchObject({
      ads_account_id: accounts.data[0].id,
      key: expect.stringMatching(/^\d+$/),
      campaign_id: expect.stringMatching(/^\d+$/),
      status: expect.stringMatching(/^(ENABLED|PAUSED|REMOVED)$/),
    })

    const adGroups = await breakdownRows(`${dimensionBase}&group_by=ad_group&limit=100`)
    expect(adGroups.every((row) => row.campaign_id && row.ad_group_id === row.key)).toBe(true)
    const keywords = await breakdownRows(`${dimensionBase}&group_by=keyword&limit=100`)
    expect(keywords.every((row) => row.keyword_id === row.key && row.ad_group_id)).toBe(true)
    // Названия родителей приходят в строке, как у backend.
    expect(keywords.every((row) => row.campaign && row.ad_group)).toBe(true)
    expect(keywords.some((row) => /^(BROAD|PHRASE|EXACT)$/.test(String(row.match_type)))).toBe(true)

    const geography = await breakdownRows(`${dimensionBase}&group_by=geography&limit=100`)
    expect(geography.some((row) => row.geo_id === undefined)).toBe(true)
    expect(geography.every((row) => row.country === 'DE')).toBe(true)
    const berlin = await breakdownRows(
      `${dimensionBase}&group_by=geography&region=Berlin&limit=100`,
    )
    expect(berlin.length).toBeGreaterThan(0)
    expect(berlin.every((row) => row.region === 'Berlin')).toBe(true)

    const selectedIds = [accounts.data[0].id, accounts.data[8].id].join(',')
    const daily = await breakdownRows(
      `group_by=day&from=2026-09-15&to=2026-09-15&ads_account_ids=${selectedIds}`,
    )
    expect(daily).toHaveLength(2)
    expect(daily.every((row) => row.key === '2026-09-15')).toBe(true)
    expect(new Set(daily.map((row) => row.currency_code))).toEqual(new Set(['EUR', 'CHF']))

    const sortedAccounts = await breakdownRows(
      'group_by=account&from=2026-09-09&to=2026-09-15&sort=spend&order=desc',
    )
    expect(sortedAccounts).toHaveLength(10)
    expect(sortedAccounts[0].label).toContain('LOCAL MOCK Account')
    const spends = sortedAccounts.map(spend)
    expect(spends).toEqual([...spends].sort((left, right) => right - left))
  })

  it('supports the account UI lifecycle and valid export formats', async () => {
    const base = await start('full')
    const headers = await login(base)
    const createdResponse = await fetch(`${base}/api/v1/ads-accounts`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'UI lifecycle account',
        google_ads_customer_id: '1234567890',
        currency_code: 'EUR',
        country_code: 'DE',
      }),
    })
    expect(createdResponse.status).toBe(201)
    const created = (await createdResponse.json()) as BackendDataEnvelope<GoogleAdsAccount>
    expect(created.data.connection_status).toBe('disconnected')
    const disconnected = created.data
    const oauth = (await (
      await fetch(`${base}/api/v1/google-ads/accounts/${disconnected.id}/oauth`, { headers })
    ).json()) as BackendDataEnvelope<GoogleAdsOAuthStart>
    const callback = await fetch(`${base}${oauth.data.authorization_url}`, { headers })
    expect(callback.ok).toBe(true)
    const connection = (await (
      await fetch(`${base}/api/v1/google-ads/accounts/${disconnected.id}/connection`, { headers })
    ).json()) as BackendDataEnvelope<GoogleAdsConnection>
    expect(connection.data.connected).toBe(true)
    const disconnect = await fetch(
      `${base}/api/v1/google-ads/accounts/${disconnected.id}/connection`,
      { method: 'DELETE', headers },
    )
    expect(disconnect.status).toBe(204)
    const disconnectedAgain = (await (
      await fetch(`${base}/api/v1/google-ads/accounts/${disconnected.id}/connection`, { headers })
    ).json()) as BackendDataEnvelope<GoogleAdsConnection>
    expect(disconnectedAgain.data.connected).toBe(false)
    expect((await fetch(`${base}${oauth.data.authorization_url}`, { headers })).ok).toBe(true)

    const revoke = await fetch(`${base}/api/v1/google-ads/accounts/${disconnected.id}/grant`, {
      method: 'DELETE',
      headers,
    })
    expect(revoke.status).toBe(204)
    const afterRevoke = (await (
      await fetch(`${base}/api/v1/ads-accounts/${disconnected.id}`, { headers })
    ).json()) as BackendDataEnvelope<GoogleAdsAccount>
    expect(afterRevoke.data.connection_status).toBe('disconnected')
    expect(afterRevoke.data.last_sync_error).toBe('LOCAL MOCK: Google OAuth grant revoked')

    expect((await fetch(`${base}${oauth.data.authorization_url}`, { headers })).ok).toBe(true)

    const sync = await fetch(`${base}/api/v1/google-ads/accounts/${disconnected.id}/sync`, {
      method: 'POST',
      headers,
    })
    expect(sync.ok).toBe(true)
    const jobs = (await (
      await fetch(`${base}/api/v1/google-ads/sync-jobs?ads_account_id=${disconnected.id}`, {
        headers,
      })
    ).json()) as BackendListEnvelope<GoogleAdsSyncRunDto>
    expect(jobs.data.length).toBeGreaterThan(0)

    const csv = await fetch(`${base}/api/v1/analytics/export?format=csv`, { headers })
    expect(csv.headers.get('content-type')).toContain('text/csv')
    const filteredCsv = await fetch(
      `${base}/api/v1/analytics/export?format=csv&group_by=search_term&ads_account_ids=00000000-0000-4010-8000-000000000001&campaign_id=1001&ad_group_id=10011&ad_id=100111&keyword=1001181&status=enabled&sort=clicks&order=desc&columns=search_term,account,clicks`,
      { headers },
    )
    const filteredCsvText = await filteredCsv.text()
    expect(filteredCsvText.split('\n')[0]).toBe('search_term,account,clicks')
    expect(filteredCsvText).toContain('local search query 1')
    expect(filteredCsvText).toContain('LOCAL MOCK Account 01')
    expect(filteredCsvText).not.toContain('LOCAL MOCK Account 02')
    const xlsx = await fetch(`${base}/api/v1/analytics/export?format=xlsx`, { headers })
    expect(xlsx.headers.get('content-type')).toContain('spreadsheetml')
    const workbook = Buffer.from(await xlsx.arrayBuffer())
    expect(workbook.subarray(0, 2).toString()).toBe('PK')
    expect(workbook.includes(Buffer.from('[Content_Types].xml'))).toBe(true)
    expect(workbook.includes(Buffer.from('xl/worksheets/sheet1.xml'))).toBe(true)
  })

  it('provides isolated empty and error scenarios without fallback', async () => {
    const emptyBase = await start('empty')
    const emptyHeaders = await login(emptyBase)
    const empty = (await (
      await fetch(`${emptyBase}/api/v1/ads-accounts`, { headers: emptyHeaders })
    ).json()) as BackendListEnvelope<GoogleAdsAccount>
    expect(empty.data).toEqual([])

    const limitedBase = await start('rate-limit')
    const limitedHeaders = await login(limitedBase)
    expect((await fetch(`${limitedBase}/api/v1/auth/me`, { headers: limitedHeaders })).ok).toBe(
      true,
    )
    const limited = await fetch(`${limitedBase}/api/v1/analytics/overview`, {
      headers: limitedHeaders,
    })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('2')
  })

  it.each([
    ['oauth-expired', 'disconnected', 'LOCAL MOCK: OAuth expired'],
    ['sync-error', undefined, 'LOCAL MOCK: synchronization failed'],
  ] as const)('applies the %s account state consistently', async (scenario, connection, error) => {
    const base = await start(scenario)
    const headers = await login(base)
    const payload = (await (
      await fetch(`${base}/api/v1/ads-accounts?limit=100`, { headers })
    ).json()) as BackendListEnvelope<GoogleAdsAccount>
    expect(payload.data.every((account) => account.last_sync_error === error)).toBe(true)
    if (connection)
      expect(payload.data.every((account) => account.connection_status === connection)).toBe(true)
    else expect(payload.data.every((account) => account.last_sync_status === 'failed')).toBe(true)

    const syncErrors = (await (
      await fetch(`${base}/api/v1/google-ads/sync-errors?limit=100`, { headers })
    ).json()) as BackendListEnvelope<{ error: string }>
    expect(syncErrors.data).toHaveLength(10)
  })

  it('starts a new running job when a failed synchronization is retried', async () => {
    const base = await start('sync-error')
    const headers = await login(base)
    const accounts = (await (
      await fetch(`${base}/api/v1/ads-accounts?limit=100`, { headers })
    ).json()) as BackendListEnvelope<GoogleAdsAccount>
    const account = accounts.data[0]

    const retry = await fetch(`${base}/api/v1/google-ads/accounts/${account.id}/sync`, {
      method: 'POST',
      headers,
    })
    expect(retry.ok).toBe(true)

    const jobs = (await (
      await fetch(`${base}/api/v1/google-ads/sync-jobs?ads_account_id=${account.id}&limit=100`, {
        headers,
      })
    ).json()) as BackendListEnvelope<GoogleAdsSyncRunDto>
    expect(jobs.data[0].status).toBe('running')
    // Формат backend: успешный запуск помечен `succeeded`, аккаунт — в `ads_account_id`.
    expect(jobs.data.some((job) => job.status === 'succeeded')).toBe(true)
    expect(jobs.data.every((job) => job.ads_account_id === account.id)).toBe(true)
    expect(jobs.data[0]).toMatchObject({
      trigger_type: 'manual',
      received: 0,
      inserted: 0,
      updated: 0,
    })
  })

  it('returns explicit authentication and server errors without data fallback', async () => {
    const base = await start('full')
    const badLogin = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant_id: 'wrong', email: 'wrong', password: 'wrong' }),
    })
    expect(badLogin.status).toBe(401)

    const failedBase = await start('server-error')
    const headers = await login(failedBase)
    expect((await fetch(`${failedBase}/api/v1/auth/me`, { headers })).ok).toBe(true)
    const failed = await fetch(`${failedBase}/api/v1/analytics/overview`, { headers })
    expect(failed.status).toBe(500)
    const payload = (await failed.json()) as { error: { code: string } }
    expect(payload.error.code).toBe('INTERNAL_ERROR')
  })
})
