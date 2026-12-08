import { Card, Select } from 'antd'
import type { TableColumnsType } from 'antd'
import { useAuditLogsQuery } from '../api/hooks'
import type { AuditLogEntry } from '../api/types'
import { DataTable, ValueCell } from '../components/list'
import { PendingData } from '../components/pending'
import { EMPTY_VALUE } from '../lib/emptyValue'
import { formatDateTime } from '../lib/format'
import { useUrlFilters } from '../lib/useUrlFilters'
import { useAppStore } from '../store/useAppStore'
import pageStyles from './Page.module.css'
import styles from './SettingsPage.module.css'
import {
  auditActionLabel,
  auditActionLabels,
  auditObjectLabel,
  pendingSystemParameters,
} from './settings'

const actionOptions = ['auth.login', 'auth.logout', 'auth.refresh', 'http.post'].map((value) => ({
  value,
  label: auditActionLabels[value],
}))

export function SettingsPage() {
  const filters = useUrlFilters()
  const currentUserId = useAppStore((state) => state.currentUser?.user_id)
  const auditLogs = useAuditLogsQuery({
    page: filters.page,
    per_page: filters.perPage,
    ...(filters.filters.action ? { action: filters.filters.action } : {}),
  })

  const columns: TableColumnsType<AuditLogEntry> = [
    {
      key: 'occurred_at',
      title: 'Время',
      dataIndex: 'occurred_at',
      width: 170,
      render: (value: string) => <span className={styles.mono}>{formatDateTime(value)}</span>,
    },
    {
      key: 'actor',
      title: 'Пользователь',
      dataIndex: 'actor_user_id',
      width: 150,
      render: (value: string | null) =>
        value ? (
          value === currentUserId ? (
            'Вы'
          ) : (
            <span className={styles.mono} title={value}>
              {value.slice(0, 8)}
            </span>
          )
        ) : (
          'Система'
        ),
    },
    {
      key: 'action',
      title: 'Действие',
      dataIndex: 'action',
      render: (value: string) => (
        <span className={styles.action}>
          <span>{auditActionLabel(value)}</span>
          {auditActionLabel(value) === value ? null : (
            <span className={styles.actionCode}>{value}</span>
          )}
        </span>
      ),
    },
    {
      key: 'object',
      title: 'Объект',
      render: (_value, row) => (
        <ValueCell
          value={
            auditObjectLabel(row) ? (
              <span className={styles.mono}>{auditObjectLabel(row)}</span>
            ) : null
          }
        />
      ),
    },
    {
      key: 'ip_address',
      title: 'IP',
      dataIndex: 'ip_address',
      width: 150,
      render: (value: string | null) => <span className={styles.mono}>{value ?? EMPTY_VALUE}</span>,
    },
  ]

  return (
    <div className={pageStyles.page}>
      <header>
        <h1 className={pageStyles.title}>Settings</h1>
        <p className={styles.subtitle}>Параметры системы и журнал действий</p>
      </header>

      <Card className={styles.panel}>
        <div className={styles.toolbar}>
          <div>
            <h2>Общие параметры системы</h2>
            <p>Настройки синхронизации, резервных копий и оповещений</p>
          </div>
        </div>
        <div className={styles.pendingWrapper}>
          <PendingData id="settings.system-parameters">
            <ul className={styles.parameters}>
              {pendingSystemParameters.map((parameter) => (
                <li key={parameter.title}>
                  <span>
                    <div>{parameter.title}</div>
                    <div className={styles.parameterDescription}>{parameter.description}</div>
                  </span>
                  <span>{EMPTY_VALUE}</span>
                </li>
              ))}
            </ul>
          </PendingData>
        </div>
      </Card>

      <Card className={styles.panel}>
        <div className={styles.toolbar}>
          <div>
            <h2>Журнал действий</h2>
            <p>Входы, выходы и изменения, выполненные через API</p>
          </div>
          <Select
            allowClear
            className={styles.actionSelect}
            placeholder="Все действия"
            value={filters.filters.action}
            options={actionOptions}
            onChange={(value) => filters.setFilter('action', value ?? null)}
          />
        </div>
        <DataTable
          query={auditLogs}
          columns={columns}
          filters={filters}
          rowKey="id"
          emptyText="Записей в журнале нет"
        />
      </Card>
    </div>
  )
}
