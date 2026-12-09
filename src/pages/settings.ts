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
