import { useQueries, useQuery, type QueryKey, type UseQueryResult } from '@tanstack/react-query'
import { apiRequest, type ApiError } from '../services/api'
import {
  mapDataEnvelope,
  mapListEnvelope,
  normalizeAnalyticsBreakdown,
  normalizeAnalyticsOverview,
  normalizeGoogleAdsAccount,
  normalizeSyncError,
  normalizeSyncJob,
  withApiQuery,
  type FormQueryParams,
} from './adapters'
import { queryKeys, serverEntities, type QueryFilters } from './queryKeys'
import { apiRoutes } from './routes'
import type {
  AdsAccountsQuery,
  AnalyticsBreakdown,
  AnalyticsBreakdownDto,
  AnalyticsBreakdownQuery,
  AnalyticsOverview,
  AnalyticsOverviewDto,
  AnalyticsOverviewQuery,
  AuditLogEntry,
  AuditLogsQuery,
  DataEnvelope,
  EntityId,
  GoogleAdsAccount,
  GoogleAdsAccountDto,
  GoogleAdsBreakdownRow,
  GoogleAdsConnection,
  GoogleAdsSyncError,
  GoogleAdsSyncHistoryQuery,
  GoogleAdsSyncJob,
  GoogleAdsSyncRunDto,
  ListEnvelope,
  PageParams,
  SystemSettings,
} from './types'

interface ApiQueryOptions {
  enabled?: boolean
  staleTime?: number
}

interface ApiListQueryOptions extends ApiQueryOptions {
  entity: string
  path: string
  params: FormQueryParams & PageParams
}

const normalizedPage = (params: Partial<PageParams>): PageParams => {
  const hasExplicitPagination = params.page !== undefined || params.per_page !== undefined
  return {
    page: params.page ?? 1,
    per_page: params.per_page ?? (hasExplicitPagination ? 50 : 100),
  }
}

export function useApiQuery<T>(
  queryKey: QueryKey,
  path: string,
  options: ApiQueryOptions = {},
): UseQueryResult<T, ApiError> {
  return useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest<T>(path, { signal }),
    ...options,
  })
}

export function useApiListQuery<T>({
  entity,
  path,
  params,
  ...options
}: ApiListQueryOptions): UseQueryResult<ListEnvelope<T>, ApiError> {
  const { page, per_page: perPage, filters: nestedFilters, ...rest } = params
  const filters = { ...rest, ...nestedFilters } as QueryFilters
  const queryKey = queryKeys.list(entity, filters, { page, per_page: perPage })

  return useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest<ListEnvelope<T>>(withApiQuery(path, params), { signal }),
    ...options,
  })
}

export function useAdsAccountsQuery(
  params: AdsAccountsQuery = {},
): UseQueryResult<ListEnvelope<GoogleAdsAccount>, ApiError> {
  const page = normalizedPage(params)
  return useQuery({
    queryKey: queryKeys.list(serverEntities.adsAccounts, params, page),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<ListEnvelope<GoogleAdsAccountDto>>(
        withApiQuery(apiRoutes.adsAccounts.list, params),
        { signal },
      )
      return mapListEnvelope(envelope, normalizeGoogleAdsAccount)
    },
  })
}

export function useAdsAccountQuery(
  accountId: EntityId,
  options: ApiQueryOptions = {},
): UseQueryResult<DataEnvelope<GoogleAdsAccount>, ApiError> {
  return useQuery({
    queryKey: queryKeys.detail(serverEntities.adsAccounts, accountId),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<DataEnvelope<GoogleAdsAccountDto>>(
        apiRoutes.adsAccounts.detail(accountId),
        { signal },
      )
      return mapDataEnvelope(envelope, normalizeGoogleAdsAccount)
    },
    ...options,
  })
}

export function useGoogleAdsConnectionQuery(
  accountId: EntityId,
  options: ApiQueryOptions = {},
): UseQueryResult<DataEnvelope<GoogleAdsConnection>, ApiError> {
  return useApiQuery(
    queryKeys.detail(serverEntities.googleAdsConnections, accountId),
    apiRoutes.googleAds.connection(accountId),
    options,
  )
}

export function useAnalyticsOverviewQuery(
  params: AnalyticsOverviewQuery = {},
  options: ApiQueryOptions = {},
): UseQueryResult<DataEnvelope<AnalyticsOverview>, ApiError> {
  return useQuery({
    queryKey: queryKeys.filtered(serverEntities.analyticsOverview, params),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<DataEnvelope<AnalyticsOverviewDto>>(
        withApiQuery(apiRoutes.analytics.overview, params),
        { signal },
      )
      return mapDataEnvelope(envelope, normalizeAnalyticsOverview)
    },
    ...options,
  })
}

export function useAnalyticsBreakdownQuery(
  params: AnalyticsBreakdownQuery,
  options: ApiQueryOptions = {},
): UseQueryResult<DataEnvelope<AnalyticsBreakdown>, ApiError> {
  return useQuery({
    queryKey: queryKeys.list(serverEntities.analyticsBreakdown, params, normalizedPage(params)),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<DataEnvelope<AnalyticsBreakdownDto>>(
        withApiQuery(apiRoutes.analytics.breakdown, params),
        { signal },
      )
      return mapDataEnvelope(envelope, normalizeAnalyticsBreakdown)
    },
    ...options,
  })
}

export function useAnalyticsBreakdownListQuery<T extends GoogleAdsBreakdownRow>(
  params: AnalyticsBreakdownQuery,
  options: ApiQueryOptions = {},
): UseQueryResult<ListEnvelope<T>, ApiError> {
  return useQuery({
    queryKey: queryKeys.list(serverEntities.analyticsBreakdown, params, normalizedPage(params)),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<DataEnvelope<AnalyticsBreakdownDto>>(
        withApiQuery(apiRoutes.analytics.breakdown, params),
        { signal },
      )
      const normalized = normalizeAnalyticsBreakdown(envelope.data)
      return {
        data: normalized.rows as T[],
        meta: normalized.pagination,
        search_terms_may_be_omitted: normalized.search_terms_may_be_omitted,
      }
    },
    ...options,
  })
}

export function useAnalyticsBreakdownQueries(
  paramsList: readonly AnalyticsBreakdownQuery[],
  options: ApiQueryOptions = {},
): UseQueryResult<DataEnvelope<AnalyticsBreakdown>, ApiError>[] {
  return useQueries({
    queries: paramsList.map((params) => ({
      queryKey: queryKeys.list(serverEntities.analyticsBreakdown, params, normalizedPage(params)),
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const envelope = await apiRequest<DataEnvelope<AnalyticsBreakdownDto>>(
          withApiQuery(apiRoutes.analytics.breakdown, params),
          { signal },
        )
        return mapDataEnvelope(envelope, normalizeAnalyticsBreakdown)
      },
      ...options,
    })),
  }) as UseQueryResult<DataEnvelope<AnalyticsBreakdown>, ApiError>[]
}

/** Журнал аудита. Период передаётся датами `YYYY-MM-DD`, конечный день включается целиком. */
export function useAuditLogsQuery(
  params: AuditLogsQuery = {},
): UseQueryResult<ListEnvelope<AuditLogEntry>, ApiError> {
  return useQuery({
    queryKey: queryKeys.list(serverEntities.auditLogs, params, normalizedPage(params)),
    queryFn: ({ signal }) =>
      apiRequest<ListEnvelope<AuditLogEntry>>(withApiQuery(apiRoutes.auth.auditLogs, params), {
        signal,
      }),
  })
}

/** Действующие настройки системы; backend отдаёт их только на чтение. */
export function useSystemSettingsQuery(): UseQueryResult<DataEnvelope<SystemSettings>, ApiError> {
  return useApiQuery(queryKeys.entity(serverEntities.systemSettings), apiRoutes.systemSettings)
}

export function useGoogleAdsSyncJobsQuery(
  params: GoogleAdsSyncHistoryQuery = {},
): UseQueryResult<ListEnvelope<GoogleAdsSyncJob>, ApiError> {
  return useQuery({
    queryKey: queryKeys.list(serverEntities.googleAdsSyncJobs, params, normalizedPage(params)),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<ListEnvelope<GoogleAdsSyncRunDto>>(
        withApiQuery(apiRoutes.googleAds.syncJobs, params),
        { signal },
      )
      return mapListEnvelope(envelope, normalizeSyncJob)
    },
  })
}

export function useGoogleAdsSyncErrorsQuery(
  params: GoogleAdsSyncHistoryQuery = {},
): UseQueryResult<ListEnvelope<GoogleAdsSyncError>, ApiError> {
  return useQuery({
    queryKey: queryKeys.list(serverEntities.googleAdsSyncErrors, params, normalizedPage(params)),
    queryFn: async ({ signal }) => {
      const envelope = await apiRequest<ListEnvelope<GoogleAdsSyncRunDto>>(
        withApiQuery(apiRoutes.googleAds.syncErrors, params),
        { signal },
      )
      return mapListEnvelope(envelope, normalizeSyncError)
    },
  })
}
