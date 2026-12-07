/**
 * Реестр только актуальных заглушек этапа Google Ads (GA-28).
 *
 * Ссылки на задачи старого call/CRM-продукта удалены после смены ТЗ. Новая запись
 * добавляется сюда только для элемента, который остаётся в активной карте Google Ads.
 */

export type PendingVariant = 'cell' | 'column' | 'filter' | 'action' | 'block' | 'tab' | 'screen'

export interface PendingEntry {
  screen: string
  element: string
  variant: PendingVariant
  issue: string
  note?: string
}

const registry: Record<string, PendingEntry> = {
  'analytics.geography': {
    screen: 'Geography',
    element: 'Разрез по географии',
    variant: 'block',
    issue: 'backend',
    note: 'group_by=geography и group_by=region возвращают 400 INVALID_ANALYTICS_FILTER',
  },
  'analytics.geo-filters': {
    screen: 'Geography, Campaigns, Ad Groups, Ads, Keywords, Search Terms',
    element: 'Фильтры по стране, региону, городу и Geo ID',
    variant: 'filter',
    issue: 'backend',
    note: 'нет разреза geography для списка значений; фильтров region и geo_id нет в API',
  },
  'analytics.hierarchy-cpc-cpa': {
    screen: 'Ad Groups, Ads',
    element: 'CPC и CPA',
    variant: 'column',
    issue: 'backend',
    note: 'в разрезах ad_group и ad нет average_cpc_minor и google_ads_cpa_minor',
  },
  'analytics.device-cpa': {
    screen: 'Devices',
    element: 'CPA',
    variant: 'column',
    issue: 'backend',
    note: 'в разрезе device нет google_ads_cpa_minor',
  },
  'analytics.row-attributes': {
    screen: 'Campaigns, Ad Groups, Ads, Keywords, Search Terms, Devices',
    element: 'Аккаунт, статус, тип и родительские сущности строки',
    variant: 'column',
    issue: 'backend',
    note: 'строка разреза содержит только key, label, currency_code и metrics',
  },
  'analytics.status-filters': {
    screen: 'Campaigns, Ad Groups, Ads, Keywords, Search Terms',
    element: 'Фильтры «Статус» и «Соответствие»',
    variant: 'filter',
    issue: 'backend',
    note: 'status возвращает пустой список, match_type игнорируется',
  },
  'analytics.sorting': {
    screen: 'Dashboard, Campaigns, Ad Groups, Ads, Keywords, Search Terms, Devices',
    element: 'Сортировка таблиц',
    variant: 'action',
    issue: 'backend',
    note: 'параметры sort и order игнорируются',
  },
}

export type PendingId = string

export interface ListedPendingEntry extends PendingEntry {
  id: PendingId
}

export function getPendingEntry(id: PendingId): PendingEntry {
  const entry = registry[id]
  if (!entry) throw new Error(`Unknown active pending entry: ${id}`)
  return entry
}

export function listPending(): ListedPendingEntry[] {
  return Object.entries(registry).map(([id, entry]) => ({ id, ...entry }))
}

export function listPendingByIssue(): Array<{ issue: string; entries: ListedPendingEntry[] }> {
  const groups = new Map<string, ListedPendingEntry[]>()
  for (const entry of listPending()) {
    const entries = groups.get(entry.issue) ?? []
    entries.push(entry)
    groups.set(entry.issue, entries)
  }
  return [...groups.entries()].map(([issue, entries]) => ({ issue, entries }))
}

export function pendingTooltip(entry: PendingEntry): string {
  return [entry.element, `ожидает ${entry.issue}`, entry.note].filter(Boolean).join(' · ')
}
