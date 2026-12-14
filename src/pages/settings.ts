import type { AuditLogEntry, SystemSettings } from '../api/types'

/** Подписи действий журнала, которые backend пишет сейчас; неизвестный код показывается как есть. */
export const auditActionLabels: Record<string, string> = {
  'auth.login': 'Вход в систему',
  'auth.logout': 'Выход из системы',
  'auth.refresh': 'Продление сессии',
  'http.post': 'Изменение через API',
  'http.put': 'Изменение через API',
  'http.patch': 'Изменение через API',
  'http.delete': 'Удаление через API',
}

export function auditActionLabel(action: string): string {
  return auditActionLabels[action] ?? action
}

/**
 * Действия, которые backend пишет общим кодом `http.<метод>`: что именно произошло, видно только
 * по пути запроса. Порядок важен — более конкретный путь стоит выше.
 */
const auditRouteLabels: ReadonlyArray<{ method: string; path: RegExp; label: string }> = [
  {
    method: 'POST',
    path: /\/google-ads\/accounts\/[^/]+\/oauth$/,
    label: 'Подключение аккаунта через OAuth',
  },
  {
    method: 'DELETE',
    path: /\/google-ads\/accounts\/[^/]+\/connection$/,
    label: 'Отключение аккаунта',
  },
  {
    method: 'DELETE',
    path: /\/google-ads\/accounts\/[^/]+\/grant$/,
    label: 'Отзыв доступа Google',
  },
  { method: 'POST', path: /\/google-ads\/accounts\/[^/]+\/sync$/, label: 'Запуск синхронизации' },
  {
    method: 'POST',
    path: /\/google-ads\/accounts\/[^/]+\/reconcile$/,
    label: 'Пересчёт данных за день',
  },
  {
    method: 'POST',
    path: /\/google-ads\/accounts\/[^/]+\/backfills$/,
    label: 'Запуск исторической загрузки',
  },
  {
    method: 'POST',
    path: /\/google-ads\/accounts\/[^/]+\/collector-token$/,
    label: 'Выдача ключа сборщика',
  },
  {
    method: 'DELETE',
    path: /\/google-ads\/accounts\/[^/]+\/collector-token$/,
    label: 'Отзыв ключа сборщика',
  },
  { method: 'POST', path: /\/ads-accounts$/, label: 'Добавление аккаунта' },
  { method: 'PUT', path: /\/ads-accounts\/[^/]+$/, label: 'Изменение аккаунта' },
  { method: 'DELETE', path: /\/ads-accounts\/[^/]+$/, label: 'Удаление аккаунта' },
  { method: 'POST', path: /\/auth\/logout-all$/, label: 'Выход на всех устройствах' },
  { method: 'POST', path: /\/auth\/logout$/, label: 'Выход из системы' },
  {
    method: 'POST',
    path: /\/auth\/2fa\/(setup|confirm)$/,
    label: 'Настройка двухфакторной защиты',
  },
]

/** Понятное название действия: по пути запроса, иначе по коду, иначе сам код. */
export function auditEntryLabel(entry: AuditLogEntry): string {
  const method = text(entry.metadata?.method)?.toUpperCase()
  const path = text(entry.metadata?.path)?.split('?')[0]
  if (method && path) {
    const route = auditRouteLabels.find((item) => item.method === method && item.path.test(path))
    if (route) return route.label
  }
  return auditActionLabel(entry.action)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

/**
 * Объект действия. Для HTTP-событий backend кладёт метод и путь в `metadata` — они понятнее,
 * чем внутренний идентификатор маршрута.
 */
export function auditObjectLabel(entry: AuditLogEntry): string | null {
  const method = text(entry.metadata?.method)
  const path = text(entry.metadata?.path)
  if (path) return method ? `${method} ${path}` : path

  const type = text(entry.resource_type)
  const id = text(entry.resource_id)
  if (type && id) return `${type} · ${id}`
  return type ?? id
}

function seconds(value: number | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  if (value % 86_400 === 0) return `${value / 86_400} сут.`
  if (value % 3_600 === 0) return `${value / 3_600} ч`
  if (value % 60 === 0) return `${value / 60} мин`
  return `${value} с`
}

function yesNo(value: boolean | undefined, yes: string, no: string): string | null {
  return typeof value === 'boolean' ? (value ? yes : no) : null
}

export interface SystemSettingRow {
  title: string
  description: string
  value: string | null
}

/**
 * Параметры системы в порядке прототипа. Backend отдаёт их только на чтение, поэтому здесь
 * значения, а не элементы управления; отсутствующее значение показывается прочерком.
 */
export function systemSettingRows(settings: SystemSettings | undefined): SystemSettingRow[] {
  const sync = settings?.sync
  const retry = settings?.retry
  const interval = seconds(sync?.backend_interval_seconds)
  return [
    {
      title: 'Частота синхронизации',
      description: 'Как часто система опрашивает Google Ads API',
      value:
        sync?.backend_enabled === false
          ? 'Отключена'
          : interval
            ? `Каждые ${interval}`
            : sync?.collector_interval_managed_externally
              ? 'Задаётся на сборщике'
              : null,
    },
    {
      title: 'Глубина исторической загрузки',
      description: 'Период, который загружается при первом подключении аккаунта',
      value: typeof sync?.history_days === 'number' ? `${sync.history_days} дн.` : null,
    },
    {
      title: 'Обновление свежих данных',
      description: 'Google Ads корректирует статистику задним числом',
      value: seconds(sync?.collector_overlap_seconds ?? sync?.backend_overlap_seconds),
    },
    {
      title: 'Полная сверка данных',
      description: 'Как часто статистика пересчитывается целиком',
      value: seconds(sync?.backend_reconcile_interval_seconds),
    },
    {
      title: 'Резервное копирование',
      description: 'Расписание копий хранилища статистики',
      value: yesNo(
        settings?.backups?.managed_externally,
        'Управляется вне системы',
        'Не настроено',
      ),
    },
    {
      title: 'Автоповтор при ошибке API',
      description: 'Число попыток до признания запуска неуспешным',
      value:
        typeof retry?.job_max_attempts === 'number' ? `До ${retry.job_max_attempts} попыток` : null,
    },
    {
      title: 'Технические оповещения администратору',
      description: 'Сообщение при потере авторизации и превышении лимита',
      value: yesNo(settings?.alerts?.enabled, 'Включены', 'Выключены'),
    },
  ]
}
