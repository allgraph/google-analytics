import { describe, expect, it } from 'vitest'
import type { AuditLogEntry } from '../api/types'
import { auditActionLabel, auditObjectLabel } from './settings'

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
