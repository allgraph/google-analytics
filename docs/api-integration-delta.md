# Реестр расхождений и карта интеграции

Рабочий документ этапа «Централизованная аналитика Google Ads». Описывает, как frontend сопряжён с
фактическим backend API и чего backend пока не обеспечивает. Сверено с `dev.adcalltrack.de`
08.12.2026.

## Источники

| Документ | Что это | Статус |
|---|---|---|
| [openapi-backend.yaml](./openapi-backend.yaml) | Спецификация backend: пути, методы, параметры | Источник для маршрутов. Ответы аналитики не описывает |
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
| Keywords, Search Terms | `/keywords`, `/search-terms` | `/analytics/breakdown` (`keyword`, `search_term`) | работает; пометки скрытых Google запросов нет |
| Geography | `/geography` | `/analytics/breakdown` (`geography`) | работает; регион приходит кодом |
| Devices | `/devices` | `/analytics/breakdown` (`device`) | работает; «Доля кликов» считается на frontend |
| Sync / System Status | `/sync` | `/google-ads/sync-jobs`, `/google-ads/sync-errors` | работает; типа запуска нет |
| Settings | `/settings` | `/auth/audit-logs` | журнал действий работает; параметры системы — заглушка |
| Экспорт | кнопка в таблицах | `/analytics/export` | скачивается только CSV с фиксированными колонками |

## Открытые задачи backend

| Что нужно | На что влияет |
|---|---|
| Экспорт: `format=xlsx`, параметр `columns`, сортировка, фильтры экрана, разрезы `region` и `geography` | кнопка «Экспорт» во всех таблицах |
| API чтения и сохранения параметров системы | Settings, заглушка `settings.system-parameters` |
| Признак скрытого Google поискового запроса в разрезе `search_term` | Search Terms |
| `google_conversion_value_minor` и `google_ads_roas` равны нулю | Dashboard, Campaigns, Keywords, Search Terms |
| Название региона вместо кода `geoTargetConstants/…` | Geography |
| Тип запуска синхронизации: авто, вручную, повтор | Sync / System Status |
| Период в `/auth/audit-logs` принимает только RFC3339; даты `YYYY-MM-DD` дают 400 | Settings, фильтр журнала по периоду |
| `openapi.yaml` не описывает ответы аналитики и параметры `sort` / `order` | контракт, типы frontend |
| `Cache-Control: no-cache` для `index.html` и 404 на отсутствующие файлы сборки | обновление страницы после деплоя |
| Время ответа: `search_term` около 7,5 с, география около 3,5 с на 50 строк | Search Terms, Geography |

## Как поддерживать документ

1. Источник правды о незакрытом в интерфейсе — реестр заглушек в коде; этот документ объясняет
   причины.
2. Backend закрыл задачу → снять заглушку или обход, обновить строку карты экранов и убрать строку
   из открытых задач.
3. Расхождение в именах полей или кодах, найденное при интеграции, — добавить в таблицу расхождений
   по форме и в адаптер, а не править молча в страницах.
4. При каждой сверке с backend обновлять дату в начале документа.
