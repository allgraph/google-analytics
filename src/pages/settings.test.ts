import { describe, expect, it } from 'vitest'
import type { AuditLogEntry } from '../api/types'
import { auditActionLabel, auditObjectLabel, systemSettingRows } from './settings'

function entry(values: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: 'log-1',
    tenant_id: 'tenant-1',
    actor_user_id: 'user-1',
    action: 'auth.login',
    resource_type: 'auth_user',
    resource_id: 'user-1',
    ip_address: null,
    user_agent: null,
    metadata: null,
    occurred_at: '2026-12-08T10:00:00Z',
    ...values,
  }
}

describe('settings audit log', () => {
  it('подписывает известные действия и оставляет неизвестный код как есть', () => {
    expect(auditActionLabel('auth.login')).toBe('Вход в систему')
    expect(auditActionLabel('google_ads.sync')).toBe('google_ads.sync')
  })

  it('показывает метод и путь для HTTP-событий', () => {
    expect(
      auditObjectLabel(
        entry({
          action: 'http.post',
          resource_type: 'http_route',
          resource_id: 'route-7',
          metadata: { method: 'POST', path: '/api/v1/ads-accounts', status: 201 },
        }),
      ),
    ).toBe('POST /api/v1/ads-accounts')
  })

  it('показывает тип и идентификатор ресурса, если пути нет', () => {
    expect(auditObjectLabel(entry({}))).toBe('auth_user · user-1')
    expect(auditObjectLabel(entry({ resource_id: null }))).toBe('auth_user')
    expect(auditObjectLabel(entry({ resource_type: null, resource_id: null }))).toBeNull()
  })
})

describe('system settings', () => {
  const value = (rows: ReturnType<typeof systemSettingRows>, title: string) =>
    rows.find((row) => row.title === title)?.value

  it('переводит настройки backend в читаемые значения', () => {
    const rows = systemSettingRows({
      sync: {
        backend_enabled: true,
        backend_interval_seconds: 3600,
        backend_overlap_seconds: 300,
        backend_reconcile_interval_seconds: 86_400,
        collector_overlap_seconds: 86_400,
        history_days: 90,
      },
      retry: { collector_batch_max_attempts: 4, job_max_attempts: 5 },
      backups: { managed_externally: true },
      alerts: { enabled: false, telegram_configured: false },
    })
    expect(value(rows, 'Частота синхронизации')).toBe('Каждые 1 ч')
    expect(value(rows, 'Глубина исторической загрузки')).toBe('90 дн.')
    expect(value(rows, 'Обновление свежих данных')).toBe('1 сут.')
    expect(value(rows, 'Полная сверка данных')).toBe('1 сут.')
    expect(value(rows, 'Резервное копирование')).toBe('Управляется вне системы')
    expect(value(rows, 'Автоповтор при ошибке API')).toBe('До 5 попыток')
    expect(value(rows, 'Технические оповещения администратору')).toBe('Выключены')
  })

  it('показывает отсутствующие значения как пустые и не падает без ответа', () => {
    expect(systemSettingRows(undefined).every((row) => row.value === null)).toBe(true)
    expect(
      value(systemSettingRows({ sync: { backend_enabled: false } }), 'Частота синхронизации'),
    ).toBe('Отключена')
  })
})
