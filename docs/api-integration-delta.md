# Реестр расхождений и карта интеграции

Рабочий документ этапа «Централизованная аналитика Google Ads». Описывает, как frontend сопряжён с
фактическим backend API и чего backend пока не обеспечивает. Сверено с `dev.adcalltrack.de`
10.12.2026.

## Источники

| Документ | Что это | Статус |
|---|---|---|
| [openapi-backend.yaml](./openapi-backend.yaml) | Копия `https://api-dev.adcalltrack.de/openapi.yaml` от 10.12.2026: пути, методы, параметры, схема отчёта аналитики | Источник для маршрутов и параметров |
| `src/api/types/domains.ts` | Wire DTO, записанные по фактическим ответам backend | Действующий контракт полей ответов |
| `project-materials/planning/НОВОЕ_ТЗ_GOOGLE_ADS_ПЛАН_1_МЕСЯЦ.md` | План и обязательный объём этапа | Требования |
| `project-materials/prototype/Callgraph Ads - мультиаккаунт Google Ads.html` | Прототип: состав экранов и элементов | Эталон интерфейса |
| [openapi.yaml](./openapi.yaml), [api-contract.md](./api-contract.md) | Контракт прежнего продукта (звонки, заявки, финансы) | Исторический, для этого этапа не действует |

## Правило

Экраны и их элементы согласованы прототипом. Если backend не отдаёт данных под элемент, элемент
остаётся на месте, но неактивен и помечен «нет данных» через реестр `src/lib/pendingRegistry.ts`
(список виден на `/debug/pending`). Сортировка, фильтрация и агрегация — задачи backend: на frontend
они не дублируются.

## Фактический формат аналитики backend

`/analytics/overview` и `/analytics/breakdown` на `dev.adcalltrack.de` отвечают не так, как описывал
раздел выше, поэтому wire DTO в `src/api/types/domains.ts` и адаптеры в `src/api/adapters.ts`
приведены к фактическому ответу:

- строка — `{ key, label, currency_code, metrics }` плюс атрибуты сущности, применимые к разрезу:
  `ads_account_id`, `status`, `type`, `match_type`, `campaign_id`, `ad_group_id`, `ad_id`,
  `keyword_id`, `headline`, `device`, `country`, `region`, `city`, `geo_id`;
- `status` и `match_type` приходят в верхнем регистре (`ENABLED`, `PHRASE`), адаптер приводит их к
  frontend-значениям; статус поисковой фразы (`NONE`, `ADDED`, `EXCLUDED`) статусом сущности не
  считается;
- метрики: `google_ads_spend_minor`, `impressions`, `ad_clicks`, `google_conversions`,
  `conversion_rate` (доля), `google_conversion_value_minor`, `google_ads_roas`, `average_cpc_minor`,
  `ctr_percent` (проценты), `google_ads_cpa_minor`; отсутствующее поле становится `null`,
  исключений адаптер не бросает;
- `overview` отдаёт строки по аккаунтам и `totals` — итоги по валютам в виде таких же строк с
  `key: "all"`;
- `breakdown` отдаёт `pagination { limit, offset, total }` и `data_source` (`all` для смешанной
  выборки);
- `sort`/`order`, фильтры `status`, `match_type`, `country`, `region`, `city`, `geo_id` и разрезы
  `region`, `geography` работают;
- `keyword_id` и текст поисковой фразы повторяются в разных группах, поэтому ключ строки таблицы
  составной (аккаунт, кампания, группа, `key`).

Локальный mock сериализует ответы в этот же формат (`wireOverview`, `wireBreakdown` в
`dev-mocks/server.ts`).

## Расхождения по форме — гасятся адаптером

Задач backend по ним нет: вся разница живёт в адаптерах `src/api/adapters.ts`.

| Аспект | Frontend | Backend | Решение |
|---|---|---|---|
| Пагинация | `page` / `per_page` | `limit` / `offset` | `withApiQuery` переводит запрос, `normalizePagination` — ответ |
| Деньги | `{ amount, currency }` | целое в minor units | `fromMinorUnits`, форматирование в `src/lib/format.ts` |
| CTR | доля 0–1 | `ctr_percent`, проценты | деление на 100 в адаптере |
| Статус и тип соответствия | нижний регистр | верхний регистр | приведение в адаптере |
| Список аккаунтов в запросе | массив | `ads_account_ids` через запятую | `withApiQuery` |
| Источник данных | `demo` / `google_ads` / `unverified` | ещё и `all` для смешанной выборки | `all` показывается как `unverified` |

## Карта экранов

| Раздел | Маршрут | Ручки backend | Состояние |
|---|---|---|---|
| Dashboard | `/dashboard` | `/analytics/overview`, `/analytics/breakdown` (`account`, `day`) | работает |
| Google Ads Accounts | `/accounts` | `/ads-accounts`, `/google-ads/accounts/{id}/oauth`, `/connection`, `/grant`, `/sync` | работает |
| Campaigns, Ad Groups, Ads | `/campaigns`, `/ad-groups`, `/ads` | `/analytics/breakdown` (`campaign`, `ad_group`, `ad`) | работает |
| Keywords, Search Terms | `/keywords`, `/search-terms` | `/analytics/breakdown` (`keyword`, `search_term`) | работает; о скрытых Google запросах сообщает общая пометка |
| Geography | `/geography` | `/analytics/breakdown` (`geography`) | работает |
| Devices | `/devices` | `/analytics/breakdown` (`device`) | работает; «Доля кликов» считается на frontend |
| Sync / System Status | `/sync` | `/google-ads/sync-jobs`, `/google-ads/sync-errors` | работает |
| Settings | `/settings` | `/settings/system`, `/auth/audit-logs` | параметры показаны только для чтения; журнал действий работает |
| Экспорт | кнопка в таблицах | `/analytics/export` | CSV и XLSX с выбранными колонками, фильтрами и сортировкой |

### Формат аккаунтов и синхронизации

- `/ads-accounts` отдаёт `timezone`, `connected_at`, `connection_status` (`connected` /
  `disconnected` / `error`), `last_sync_at`, `last_sync_status` (`succeeded` / `failed` / `null`) и
  `last_sync_error`. Неизвестные `timezone` и `connected_at` равны `null`.
- `/google-ads/sync-jobs` и `/google-ads/sync-errors` отдают запуски в одном формате:
  `id`, `ads_account_id`, `status`, `sync_kind`, `trigger_type` (`automatic` / `manual` / `backfill` /
  `retry`), `started_at`, `finished_at`, `window_start`, `window_end`, `received`, `inserted`,
  `updated`, `rows_processed`, `error_code`, `error_message`. У старых запусков `inserted`,
  `updated` и `started_at` равны `null` — интерфейс показывает прочерк. Общего числа записей и
  фильтра по статусу нет.
- `/settings/system` принимает только `GET`.
- `/analytics/breakdown?group_by=search_term` отдаёт на уровне отчёта
  `search_terms_may_be_omitted`; признака скрытия у отдельной строки нет.
- `/analytics/export` отклоняет неизвестную колонку (400), поэтому колонки, которые считает сам
  frontend (`click_share`), в запрос не попадают.

## Открытые задачи backend

Заглушек в интерфейсе нет. По сверке с ТЗ от 13.09.2026 остаётся:

| Что нужно | На что влияет |
|---|---|
| Отбор поисковых запросов по ключевому слову: `keyword` и `keyword_id` для `group_by=search_term` дают 0 строк, `keyword_id` в строке запроса нет | переход Keywords → Search Terms, колонка «Keyword ID» |
| Поиск по части текста в фильтрах `keyword` и `search_term`: сейчас только точное совпадение | строка поиска в Keywords и Search Terms |
| Названия кампании и группы в строках `keyword` и `search_term` | Keywords, Search Terms: группы вне первых 500 показаны ID |
| Сортировка `/google-ads/sync-jobs` по времени окончания, от новых к старым | Sync / System Status |
| Понятные коды действий в `/auth/audit-logs` вместо общего `http.post` | Settings: названия действий выводятся по пути запроса |
| Глубина исторической загрузки 90 дней, ТЗ предлагает 12 месяцев | данные за исторический период |
| Сохранение параметров системы (в ТЗ не входит, есть в прототипе) | Settings: сейчас только просмотр |
| `google_conversion_value_minor` и `google_ads_roas` равны нулю: в Google Ads у конверсии задана ценность 0 | Dashboard, Campaigns, Keywords, Search Terms |
| Время ответа `group_by=geography` около 10 с; выгрузка поисковых запросов не уложилась в 2 минуты | Geography, экспорт |
| Production-спецификация `api.adcalltrack.de/openapi.yaml` не обновлена; актуальная — `api-dev.adcalltrack.de/openapi.yaml` | контракт |

## Как поддерживать документ

1. Источник правды о незакрытом в интерфейсе — реестр заглушек в коде; этот документ объясняет
   причины.
2. Backend закрыл задачу → снять заглушку или обход, обновить строку карты экранов и убрать строку
   из открытых задач.
3. Расхождение в именах полей или кодах, найденное при интеграции, — добавить в таблицу расхождений
   по форме и в адаптер, а не править молча в страницах.
4. При каждой сверке с backend обновлять дату в начале документа.
