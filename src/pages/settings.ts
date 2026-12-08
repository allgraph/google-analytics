import type { AuditLogEntry } from '../api/types'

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

/** Параметры системы из прототипа, для которых backend пока не дал API. */
export const pendingSystemParameters = [
  {
    title: 'Частота синхронизации',
    description: 'Как часто система опрашивает Google Ads API',
  },
  {
    title: 'Глубина исторической загрузки',
    description: 'Период, который загружается при первом подключении аккаунта',
  },
  {
    title: 'Обновление свежих данных',
    description: 'Google Ads корректирует статистику задним числом',
  },
  {
    title: 'Резервное копирование',
    description: 'Расписание копий хранилища статистики',
  },
  {
    title: 'Автоповтор при ошибке API',
    description: 'Повторные попытки с задержкой',
  },
  {
    title: 'Технические оповещения администратору',
    description: 'Сообщение при потере авторизации и превышении лимита',
  },
] as const
