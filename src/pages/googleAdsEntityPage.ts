import type { GoogleAdsEntitiesQuery, GoogleAdsKeyword, GoogleAdsSearchTerm } from '../api/types'
import type { UrlFiltersApi } from '../lib/useUrlFilters'

export function entityQueryFromUrl(
  filters: UrlFiltersApi,
  searchKey: 'keyword' | 'search_term',
): Omit<GoogleAdsEntitiesQuery, 'entity'> {
  const query = filters.toQueryParams()
  // `ad_id` в запрос не попадает: ключевые слова и поисковые запросы привязаны к группе
  // объявлений, и с фильтром по объявлению backend возвращает пустой список.
  const {
    ads_account_id: _accountId,
    ads_account_ids: _accountIds,
    search_term: _searchTerm,
    ad_id: _adId,
    ...apiFilters
  } = query
  return {
    ...apiFilters,
    ...(filters.filters[searchKey] ? { [searchKey]: filters.filters[searchKey] } : {}),
  }
}

export function entityNavigationSearch(
  currentSearch: string,
  changes: Record<string, string | null>,
  clear: readonly string[] = [],
): string {
  const params = new URLSearchParams(currentSearch)
  ;['page', 'sort', 'order', ...clear].forEach((key) => params.delete(key))
  Object.entries(changes).forEach(([key, value]) => {
    if (value) params.set(key, value)
    else params.delete(key)
  })
  const query = params.toString()
  return query ? `?${query}` : ''
}

/**
 * Переход от ключевого слова к его поисковым запросам. Один keyword_id встречается в разных группах,
 * поэтому вместе с ним передаются кампания и группа строки. Статус сбрасывается: у поисковых
 * запросов свой набор статусов, и значение ключа дало бы пустой список.
 */
export function keywordSearchTermsSearch(
  currentSearch: string,
  row: Pick<GoogleAdsKeyword, 'keyword_id' | 'campaign_id' | 'ad_group_id'>,
): string {
  return entityNavigationSearch(
    currentSearch,
    {
      keyword: row.keyword_id,
      ...(row.campaign_id ? { campaign_id: row.campaign_id } : {}),
      ...(row.ad_group_id ? { ad_group_id: row.ad_group_id } : {}),
    },
    ['search_term', 'status'],
  )
}

export function searchTermLabel(term: Pick<GoogleAdsSearchTerm, 'name' | 'privacy_restricted'>) {
  if (term.privacy_restricted) return null
  return term.name
}
