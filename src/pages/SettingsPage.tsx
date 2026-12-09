import { Alert, Card, Skeleton } from 'antd'
import type { TableColumnsType } from 'antd'
import { useAuditLogsQuery, useSystemSettingsQuery } from '../api/hooks'
import type { AuditLogEntry } from '../api/types'
import { ApiErrorState } from '../components/ApiErrorState'
import { DataTable, FilterBar, ValueCell } from '../components/list'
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
  systemSettingRows,
} from './settings'

const actionOptions = ['auth.login', 'auth.logout', 'auth.refresh', 'http.post'].map((value) => ({
  value,
  label: auditActionLabels[value],
}))

export function SettingsPage() {
  const filters = useUrlFilters()
  const currentUserId = useAppStore((state) => state.currentUser?.user_id)
  const systemSettings = useSystemSettingsQuery()
  const period = filters.toQueryParams()
  const auditLogs = useAuditLogsQuery({
    page: filters.page,
    per_page: filters.perPage,
    ...(typeof period.from === 'string' ? { from: period.from } : {}),
    ...(typeof period.to === 'string' ? { to: period.to } : {}),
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
        {systemSettings.isPending ? (
          <div className={styles.pendingWrapper}>
            <Skeleton active paragraph={{ rows: 5 }} />
          </div>
        ) : systemSettings.isError ? (
          <div className={styles.pendingWrapper}>
            <ApiErrorState error={systemSettings.error} />
          </div>
        ) : (
          <>
            <Alert
              className={styles.readOnlyNote}
              type="info"
              showIcon
              title="Параметры показаны только для чтения"
              description="Значения задаются на стороне сервера и из интерфейса не меняются."
            />
            <ul className={styles.parameters}>
              {systemSettingRows(systemSettings.data?.data).map((parameter) => (
                <li key={parameter.title}>
                  <span>
                    <div>{parameter.title}</div>
                    <div className={styles.parameterDescription}>{parameter.description}</div>
                  </span>
                  <span className={styles.parameterValue}>{parameter.value ?? EMPTY_VALUE}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card className={styles.panel}>
        <div className={styles.toolbar}>
          <div>
            <h2>Журнал действий</h2>
            <p>Входы, выходы и изменения, выполненные через API</p>
          </div>
        </div>
        <div className={styles.filters}>
          <FilterBar
            filters={filters}
            base={[{ key: 'action', label: 'Действие', options: actionOptions }]}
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
