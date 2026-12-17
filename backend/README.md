# Перемена · Backend

NestJS + Prisma 7 + Supabase PostgreSQL. Сейчас: схема БД, API экрана кухни (задача #11), журнал чеков с продажами и возвратами (задача #13), техкарты и отчётность заведующей, авторизация, сотрудники, смены и мобильная панель.

## Запуск

Нужен Node.js 20.19+.

```bash
cd backend
npm install
cp .env.example .env      # заполнить строки подключения Supabase
npx prisma migrate resolve --applied 0_init  # только если базовые таблицы уже созданы вручную
npx prisma migrate deploy
npm run db:seed           # роли, блюда, меню на сегодня
# миграция 20261209120000_sales добавляет поля журнала чеков в sales
npm run start:dev
```

Для уже настроенной общей базы Supabase хватит `npm install` и `npm run start:dev`: миграции применены, а `db:seed` перезаписывает остатки блюд — запускать его только на своей базе. В Windows `cmd` вместо `cp` — `copy .env.example .env`.

Без Supabase можно поднять локальную базу: `npx prisma dev -d`, её адрес вписать в `DATABASE_URL` и `DIRECT_URL`, `DB_POOL_MAX=1`.

| Переменная | Назначение |
| --- | --- |
| `DATABASE_URL` | подключение приложения (пул Supabase, порт 6543) |
| `DIRECT_URL` | прямое подключение для миграций (порт 5432) |
| `SUPABASE_URL` | проект Supabase: JWT проверяются по его JWKS |
| `SUPABASE_JWT_SECRET` | только для старых проектов с HS256 |
| `CORS_ORIGIN` | адреса фронтенда через запятую |
| `BUSINESS_TIMEZONE` | часовой пояс смены, по умолчанию `Asia/Almaty` |
| `DB_POOL_MAX` | размер пула: 5 для Supabase, 1 для `prisma dev` |
| `AUTH_DISABLED` | `true` — запросы без токена идут от имени менеджера (без профиля) (вне production) |

## База данных

Базовые таблицы (`0_init`) созданы в Supabase вручную, миграция кухни их только дополняет. `roles`, `profiles` (id = пользователь Supabase Auth, FK на `auth.users`), `categories`, `dishes` (`available_quantity`, `is_available` — стоп-лист, `is_active` — каталог), `sales`, `order_items` (историческое название и цена), `menu_days` + `menu_items` (меню на дату, план порций), `break_plans` + `recommendations` (план перемены), `kitchen_operations` (журнал и идемпотентность операций кухни), `settings` (порог «мало» и партия по умолчанию). Деньги — `NUMERIC`, количества — целые с `CHECK >= 0`, на всех таблицах включён RLS (сервер ходит в БД напрямую).

## API кухни

Токен Supabase: `Authorization: Bearer <jwt>`. Ответы — JSON, ошибки — `{ statusCode, message }`.

| Метод | Путь | Роли | Что делает |
| --- | --- | --- | --- |
| GET | `/dishes` | cashier, cook, manager | меню дня: `id, category, name, description, price, stock, sold, available, combo, stockState, level` |
| GET | `/kitchen/overview` | cook, manager | план на день, порог, итоги (продано, осталось, мало, стоп-лист), следующая перемена и рекомендации |
| POST | `/dishes/:id/restock` | cook, manager | `{ amount?, createdAt? }` + `Idempotency-Key`; +`amount` (по умолчанию 10) к текущему остатку |
| PATCH | `/dishes/:id/availability` | cook, manager | `{ available, createdAt? }` + `Idempotency-Key`; стоп-лист / вернуть, остаток не меняется |
| GET | `/dishes/catalog` | cook, manager | `?date=YYYY-MM-DD` (по умолчанию сегодня); активные блюда, которых нет в меню на эту дату |
| POST | `/menu/today` | cook, manager | `{ dishId, stock?, date? }`; добавить блюдо в меню на дату (сегодня … +7 дней), 409 при повторе. `stock` применяется только к сегодняшнему меню |
| GET | `/health` | — | проверка сервера |

`stockState`: `stop` — в стоп-листе или 0 порций, `low` — меньше порога (`settings.low_stock_threshold`, 5), иначе `ok`. `level` — доля остатка 0…1 для индикатора.

Socket.IO (токен в `auth.token`): `menu:stock` — `[{ id, stock, sold, available }]`, `menu:dish` — блюдо целиком, `menu:changed` — всё меню дня, `kitchen:overview` — новая сводка.

## API чеков (задача #13)

| Метод | Путь | Роли | Что делает |
| --- | --- | --- | --- |
| POST | `/sales` | cashier, manager | продажа; `Idempotency-Key` (UUID) в заголовке или `idempotencyKey` в теле. 201 — создана, 200 — повтор, вернулся уже сохранённый чек |
| GET | `/sales` | cashier, manager | журнал за день: `?date=YYYY-MM-DD&method=all\|cash\|kaspi&cursor=&limit=` |
| GET | `/sales/:id` | cashier, manager | подробности чека; `:id` — id чека или его `Idempotency-Key` |
| POST | `/sales/:id/cancel` | cashier (свой чек текущей смены), manager | возврат: `{ reason?, createdAt? }` + `Idempotency-Key` |

Тело `POST /sales`:

```json
{
  "paymentMethod": "cash",
  "receivedAmount": 5000,
  "items": [{ "dishId": "uuid", "quantity": 2 }],
  "createdAt": "2026-12-09T05:59:15.290Z"
}
```

- Суммы — целые тенге. Цены и названия берутся из `dishes` в момент записи и копируются в `order_items` (`dish_name`, `unit_price`, `line_total`): изменение цены в меню не меняет старые чеки.
- Итог и сдачу считает сервер: `total = Σ unitPrice × quantity`; для наличных `receivedAmount` ≥ `total` (иначе 400), `changeAmount = receivedAmount − total`; для Kaspi сохраняется только способ оплаты (`receivedAmount = null`, сдача 0).
- Одинаковые `dishId` в `items` складываются. Неизвестное блюдо — 400.
- Цена, которую видел кассир: необязательные `items[].unitPrice` и `menuAt` (когда касса загрузила меню). Если `unitPrice` отличается от текущей цены, чек принимается по цене кассы, только если она действовала с `min(menuAt, createdAt)` (не дальше 7 дней назад) — по истории `dish_price_history`, которую ведёт триггер на `dishes.price` (ловит и правки вручную в Supabase). Такой случай пишется в лог. Цена, которой не было, — 400 «Цена … не действовала». Без `unitPrice` берётся текущая цена.
- Повтор с тем же ключом и тем же составом (способ оплаты, блюда, количество) возвращает сохранённый чек (200), даже если запросы пришли одновременно. Тот же ключ с другим составом — 409 «Idempotency-Key уже использован для другой продажи».
- Ошибки валидации приходят как `{ statusCode: 400, message: [...] }`, бизнес-ошибки — `message` строкой. Сохранённая продажа пишется в лог (`Продажа №N сохранена`), сбой записи — с `Idempotency-Key`.
- Остаток порций уменьшается атомарно и не уходит ниже 0.

Ответ `GET /sales`:

```json
{
  "date": "2026-12-09",
  "method": "all",
  "items": [{ "id": "uuid", "number": 6, "idempotencyKey": "uuid", "createdAt": "…", "date": "2026-12-09", "time": "11:05",
              "summary": "Компот ×2, Комбо «Перемена»", "positions": 2, "portions": 3, "paymentMethod": "kaspi",
              "total": 2150, "status": "completed", "sync": "synced", "offline": false, "cashier": "Айгерим" }],
  "counts": { "all": 9, "cash": 3, "kaspi": 6 },
  "nextCursor": 2
}
```

- Сортировка: от новых к старым по времени продажи. `limit` — до 100, по умолчанию 30. `nextCursor` — номер последнего чека страницы, передаётся в `cursor` для следующей; `null` — страниц больше нет.
- `counts` — число чеков за день для каждого фильтра (вместе с возвратами), не зависит от `method` и страницы.

`GET /sales/:id` добавляет к строке журнала `lines[]` (`dishId, name, quantity, unitPrice, lineTotal`), `subtotal`, `receivedAmount`, `changeAmount`, `syncedAt` и `cancellation` (`{ at, by, reason }` или `null`).

Статусы разделены:

- `status` — состояние заказа: `completed` или `cancelled` («Возврат»).
- `sync` — состояние синхронизации; сервер знает только принятые чеки, поэтому всегда `synced`. «В очереди (офлайн)» клиент показывает сам для чеков из своей очереди.
- `offline: true` — чек пробит офлайн и пришёл позже (между `createdAt` и `syncedAt` больше минуты).

### Возврат

- Чек ищется по id или `Idempotency-Key` продажи, поэтому возврат офлайн-чека можно отправить, ещё не зная его id.
- Повтор с тем же `Idempotency-Key` возвращает тот же результат (200). Другой ключ для уже отменённого чека — 409 «Чек уже отменён». Ключ, уже использованный для отмены другого чека, — 409.
- Сохраняются `cancelled_at` (время клиента, не раньше продажи и не позже сервера), `cancelled_by` (профиль) и `cancel_reason`; статус меняется на `cancelled` одним условным `UPDATE … WHERE status = 'completed'`, запись не удаляется.
- Кассир отменяет только свой чек текущей смены, иначе 403; заведующая — любой.
- Отменённые чеки не входят в «Продано» кухни. Порции на раздачу не возвращаются: блюдо уже выдано. Реальный возврат денег через Kaspi не выполняется.

### Socket.IO

Подключение требует токен: `io(url, { auth: { token: '<access_token>' } })` (в режиме `AUTH_DISABLED` можно без него). Без токена или с недействительным сервер шлёт `auth:error` `{ status, message }` и закрывает соединение.

- `sales:new` — новый чек (строка журнала).
- `sales:updated` — изменился статус чека (возврат).
- После продажи и возврата также приходят `menu:stock` и `kitchen:overview`. Все события отправляются только после записи в базу.

Пропущенные события клиент догружает после переподключения обычным `GET /sales`.

### Схема

Миграция `20261209120000_sales` только дополняет `sales`: `number` (сквозной номер чека), `synced_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `cancel_key` (уникальный), индексы по `created_at` и `order_items.sale_id`, CHECK на способ оплаты, статус, суммы и количество (`NOT VALID` — старые строки не проверяются). `cashier_id` теперь может быть пустым: в режиме `AUTH_DISABLED` у пользователя нет профиля.

### Тесты

```bash
npx prisma migrate deploy   # с DIRECT_URL на пустую тестовую базу
TEST_DATABASE_URL=postgres://… npm run test:e2e
```

Тесты (`test/sales.e2e.test.mjs`) поднимают приложение на случайном порту и проверяют: запись продажи и позиций, суммы и сдачу, списание порций, повтор без дубликата (в том числе одновременный), 409 на чужой ключ, ошибки 400/401/403, `auth:error` для сокета без токена и события `sales:new`, `menu:stock`, `kitchen:overview` с актуальными остатками. Общую базу Supabase для тестов не использовать: тесты добавляют свои блюда и чеки. Локальная база: `npx prisma dev`.

### Postman

Коллекция `postman/peremena-sales.postman_collection.json`: продажа, повтор, журнал с фильтрами, подробности, возврат, повторный возврат. Переменная `baseUrl` (по умолчанию `http://localhost:3000`), токен — в `token`.

## API техкарт и отчётности заведующей

| Метод | Путь | Роли | Что делает |
| --- | --- | --- | --- |
| GET | `/recipes/menu?date=YYYY-MM-DD` | cook, manager | меню на дату с ценой и себестоимостью: `{ date, today, dishes: [{ id, name, category, categoryId, description, price, combo, hasCard, ingredients, cost, margin, marginPct }] }` |
| GET | `/recipes/:dishId` | cook, manager | техкарта: `{ dish, exists, outputGrams, batchPortions, notes, items: [{ ingredientId, stocked, name, unit, unitCost, quantity, perPortion, cost, stock }], cost, margin, marginPct, updatedAt, updatedBy }`; 404 — блюда нет |
| PUT | `/recipes/:dishId` | cook, manager | создать или заменить техкарту: `{ outputGrams?, batchPortions?, notes?, items: [{ ingredientId?, name, unit, quantity }] }` (1–40 строк) |
| GET | `/categories` | cook, manager | активные категории `{ id, name }` |
| POST | `/dishes` | manager | новое блюдо в каталог `{ name, categoryId, price, description?, menuDate? }`; с `menuDate` сразу попадает в меню на эту дату, 409 — такое название уже есть |
| GET | `/reports/manager` | manager | сводка заведующей (ниже) |

### Техкарты

- `unit` — `kg`, `l` или `pcs` (единица закупки), `unitCost` — цена за кг / л / шт. `quantity` — количество **на всю партию** в г / мл / шт (до 3 знаков), `batchPortions` — выход партии в порциях (1–1000, по умолчанию 1 и не меняется, если поле не передано). `perPortion = quantity / batchPortions`.
- Стоимость строки (на партию) = `quantity / 1000 × unitCost` (для `pcs` — `quantity × unitCost`), себестоимость порции — сумма строк / `batchPortions`, `margin = price − cost`. Всё считается в `Decimal`, без float.
- Цену продуктов в техкарте не задают: `unitCost` в запросе необязателен и игнорируется. Строка со `ingredientId` — **складская**: название, единица и цена (средняя закупочная, её задаёт заведующая при поступлении) берутся из справочника, единица должна совпадать (иначе 400). Строка без `ingredientId` — **ручная**: хранит название и единицу, цены у неё нет (`unitCost: null`, `cost: null`), в себестоимость не входит (`unpriced` — сколько таких строк), не имеет остатка и не участвует в списании, пока ей не назначат `ingredientId`.
- Сохранение техкарты не меняет остатки. Списание продуктов — при отметке приготовления (ниже).
- Socket.IO: `recipes:changed` `{ dishId }` после сохранения техкарты и создания блюда; если блюдо добавлено в сегодняшнее меню — ещё `menu:dish`, `menu:changed`, `kitchen:overview`.

### Отчёт `GET /reports/manager`

```text
{ generatedAt, date,
  shift: { from, to, revenue, checks, avgCheck, cancelled: { count, amount }, payments: { cash, kaspi }, top: [{ dishId, name, portions, revenue }] },
  week:  { …те же поля за 7 дней, days: [{ date, revenue, checks }] },
  stock: { lowStockThreshold, left, items: [{ id, name, stock, sold, state }], stopList: [{ id, name, stock, available }] } }
```

- Смена — текущий рабочий день (`BUSINESS_TIMEZONE`), неделя — сегодня и 6 предыдущих дней, `days` всегда из 7 элементов, включая дни без продаж.
- Выручка, чеки, средний чек, способы оплаты и топ считаются только по чекам `completed`. Отменённые (`cancelled`) — отдельно в `cancelled`, в выручку не входят. Возвратов как отдельного статуса в модели нет.
- Топ-5 — по проданным порциям (`order_items.quantity`), при равенстве — по выручке. Остатки — по меню дня без комбо, как на экране кухни.
- Клиент обновляет отчёт по событиям `sales:new`, `sales:updated`, `menu:stock`.

### Схема

Миграция `20261210120000_tech_cards` (идемпотентная, только добавляет): `ingredients` (название уникально, `unit`, `unit_cost`), `tech_cards` (одна на блюдо, `output_grams` — выход, `notes`, `updated_by`), `tech_card_items` (норма `quantity`, уникально `tech_card_id + ingredient_id`). CHECK на единицы, цену ≥ 0, норму > 0. RLS включён. Сид заполняет справочник ингредиентов и техкарты пяти блюд.

Postman: `postman/peremena-recipes.postman_collection.json` — меню, техкарта, создание и правка, ошибки валидации, новое блюдо, отчёт.

## Склад ингредиентов и заявки на пополнение

По документу аналитика «Описание логики» продукты списываются **при отметке приготовления** (`POST /dishes/:id/restock`, «+N порц.»), а не при продаже: продажа уменьшает только готовые порции блюда. Возвраты и отмены чеков склад не трогают (правило не согласовано).

| Метод | Путь | Роли | Что делает |
| --- | --- | --- | --- |
| GET | `/ingredients?q=&all=` | cashier, cook, manager | справочник: `[{ id, name, unit, unitTitle, baseUnit, unitCost, stock, minStock, low, out, active, usedInCards, updatedAt }]`; `q` — поиск по названию, `all=true` — со скрытыми |
| GET | `/ingredients/:id` | cashier, cook, manager | одна позиция |
| POST | `/ingredients` | manager | `{ name, unit, unitCost?, minStock? }` → 201; 409 — такое название уже есть (без учёта регистра и лишних пробелов) |
| PATCH | `/ingredients/:id` | manager | `{ name?, unit?, unitCost?, minStock?, active? }`; остаток так не меняется (поле `stock` — 400); единицу можно сменить только у позиции без остатка, истории и техкарт (409) |
| POST | `/stock/receipts` | manager | поступление `{ requestId?, comment?, items: [{ ingredientId, quantity, unitCost, requestItemId? }] }` → операция; остаток растёт, цена пересчитывается средневзвешенно |
| POST | `/stock/adjustments` | manager | корректировка по пересчёту `{ reason, items: [{ ingredientId, actual }] }`; пишутся только расхождения, если их нет — 400 |
| POST | `/stock/writeoffs` | manager | списание порчи `{ reason, items: [{ ingredientId, quantity }] }`; больше остатка — 409 |
| GET | `/stock/operations?ingredientId=&type=&requestId=&limit=&before=` | cook, manager | история `{ items: [операция], next }`, `before` — курсор (`createdAt`) |
| GET | `/stock/operations/:id` | cook, manager | операция по id или `Idempotency-Key` |
| POST | `/stock/check` | cashier, cook, manager | `{ dishId, portions }` → `{ ok, hasCard, lines, shortages: [{ ingredientId, name, unit, need, stock, missing }], manualLines }` — хватит ли продуктов на N порций |
| GET | `/supply-requests?status=&mine=&limit=` | cook, manager | заявки |
| GET | `/supply-requests/:id` | cook, manager | заявка с позициями и прогрессом |
| POST | `/supply-requests` | cook, manager | `{ comment?, items: [{ ingredientId? \| name + unit, quantity }] }` → 201 (повтор с тем же ключом — 200) |
| PATCH | `/supply-requests/:id/status` | manager | `{ status: review \| approved \| rejected \| done, comment? }`; для `rejected` причина обязательна |

**Операция** (`stock_operations` + `stock_movements`): `{ id, idempotencyKey, type: receipt|adjustment|writeoff|cooking, reason, by, requestId, requestNumber, kitchenOperationId, dishId, dishName, portions, createdAt, movements: [{ ingredientId, name, unit, quantity (со знаком), balanceAfter, unitCost, requestItemId }] }`. Остаток меняется только через операцию; каждое изменение хранит сотрудника, время, причину и связь с заявкой или операцией кухни.

**Количества**: остатки и заявки — в единице закупки (кг / л / шт., 3 знака — точность до грамма/миллилитра), нормы техкарт — в г / мл / шт. Пересчёта между массой и объёмом нет. Хранение — `DECIMAL`, расчёты — `Decimal` (округление половина вверх: количество до 0,001, деньги до 0,01).

**Приготовление** (`POST /dishes/:id/restock`): в одной транзакции блокируются строки нужных ингредиентов (`FOR UPDATE`, по порядку id — без взаимоблокировок), проверяется наличие **всех** складских строк техкарты, пишется операция `cooking` со ссылкой на `kitchen_operations`, добавляются порции. Не хватает хотя бы одного — 409 `{ message: "Нельзя отметить 5 порц. «Плов»: Рис — не хватает 1 кг; …", shortages }`, ничего не меняется. Параллельные отметки не уводят остаток в минус (плюс `CHECK stock >= 0`). Повтор с тем же `Idempotency-Key` не списывает второй раз. Блюдо без техкарты или только с ручными строками отмечается без списания.

**Заявки**: `new → review | approved | rejected`, `review → approved | rejected`; `approved → partial → done` — только через поступления по заявке (`requestId` + `requestItemId`); `partial → done` — вручную, закрыть недопоставку. **Одобрение не меняет остаток.** Приход по заявке не в статусе `approved`/`partial` — 409. Позиция заявки без складской связи получает `ingredientId` при первом поступлении. Поступление без заявки разрешено.

**Socket.IO**: `stock:changed` `{ items: [ингредиент] }` после любой операции и правки справочника; `stock:low` `{ items }` — если позиция дошла до `minStock` или закончилась; `supply:changed` `{ id, number?, status? }` — создание, смена статуса, поступление по заявке. Названия событий — предложение, согласовать с Frontend.

**Схема**: миграция `20261217120000_stock` (идемпотентная, только добавляет): `ingredients.stock / min_stock / is_active`, уникальность названия без учёта регистра; `tech_cards.batch_portions`; `tech_card_items.ingredient_id` стал необязательным + `name / unit / unit_cost` для ручных строк; таблицы `stock_operations`, `stock_movements`, `supply_requests`, `supply_request_items`. CHECK на остатки ≥ 0, типы, статусы, единицы. RLS включён. Существующие строки техкарт остаются складскими с нулевым остатком — перед первой отметкой приготовления заведующей нужно внести поступление или корректировку.

**Тесты**: `npm test` — арифметика без БД; `npm run test:e2e` — `test/stock.e2e.test.mjs` (справочник, единицы, норма на порцию, списание и отказ при нехватке, атомарность, повторная отправка, поступления, корректировки, заявки, RBAC, ошибки). Тесты параллельных операций требуют настоящий PostgreSQL; на `prisma dev` (PGlite, одно соединение) их отключает `TEST_NO_CONCURRENCY=1`.

Postman: `postman/peremena-stock.postman_collection.json`.

**Открыто (к аналитику)**: роль «помощник повара» (сейчас её нет, повар видит остатки и историю), черновики новых блюд и назначение цены заведующей, правила возврата продуктов при отмене чека, нужен ли `minStock` всем позициям.

## Авторизация, сотрудники, смены, мобильная панель

Вход — только через Supabase Auth (логин и пароль хранит Supabase, своей системы паролей и публичной регистрации нет). Клиент получает `access_token` в Supabase и шлёт его как `Authorization: Bearer <jwt>`. Сервер проверяет подпись и срок токена, находит профиль в `profiles`, отклоняет отключённых (`is_active = false`, 403) и проверяет роль. Истёкший или чужой токен — 401, клиент обновляет сессию через `refresh_token` или просит войти заново.

Новый сотрудник: заведующая создаёт пользователя в Supabase → Authentication → Users (email + пароль), затем строку в `profiles` с тем же `id`, ФИО и ролью. Дальше роль и статус меняются через API.

| Метод | Путь | Роли | Что делает |
| --- | --- | --- | --- |
| GET | `/auth/me` | все | `{ id, fullName, role }` текущего сотрудника |
| GET | `/staff` | manager | сотрудники `[{ id, fullName, role, roleDescription, isActive, lastSeenAt, online, createdAt }]` |
| GET | `/staff/:id` | manager | один сотрудник, 404 — нет |
| PATCH | `/staff/:id` | manager | `{ role?, isActive? }`; 409 — снять права или отключить себя, убрать последнюю активную заведующую |
| GET | `/shifts/current` | cashier, manager | `{ shift: Shift \| null }` |
| POST | `/shifts/open` | cashier, manager | `{ openingCash }`, `Idempotency-Key`; 201 — открыта, 200 — повтор, 409 — уже есть открытая |
| POST | `/shifts/current/movements` | cashier, manager | `{ type: deposit \| withdrawal, amount, reason }`, `Idempotency-Key`; 409 — смена не открыта, инкассация больше наличности |
| POST | `/shifts/current/close` | cashier, manager | `{ countedCash, note? }`, `Idempotency-Key`; фиксирует сверку, 409 — смена уже закрыта |
| GET | `/shifts?limit=20` | manager | история смен, новые сверху |
| GET | `/shifts/:id` | manager | одна смена |
| GET | `/reports/mobile` | manager | данные мобильной панели (ниже) |

`Shift`: `{ id, number, status, openedAt, openedBy, closedAt, closedBy, openingCash, cashSales, kaspiSales, checks, deposits, withdrawals, expectedCash, countedCash, difference, closeNote, movements: [{ id, type, amount, reason, by, createdAt }] }`.

- Ожидаемая наличность = размен + наличные продажи + внесения − инкассации. Продажи — только `completed` за время смены (с `opened_at` до `closed_at` или текущего момента), отменённые не входят. Kaspi — только учёт, в наличность не входит.
- Сверка: `difference = countedCash − expectedCash` (плюс — излишек, минус — недостача). При закрытии суммы фиксируются в строке смены.
- Деньги — `NUMERIC(12,2)`, считаются через `Decimal`, без float. В JSON — числа.
- Открытой может быть только одна смена (частичный уникальный индекс). Продажи смену не требуют: офлайн-очередь работает как раньше.
- `last_seen_at` обновляется при запросах сотрудника (не чаще раза в минуту), `online` — был активен последние 5 минут.
- Socket.IO: `shift:changed` `{ id, number, status }`, `staff:changed` `{ id }`.

### Мобильная панель `GET /reports/mobile`

```text
{ generatedAt, date,
  shift: { revenue, checks, avgCheck, payments: { cash, kaspi }, cancelled: { count, amount } },
  week:  { revenue, checks, avgCheck, from, to },
  cashShift: { number, openedAt, expectedCash, cashSales, kaspiSales } | null,
  breaks: [{ title, time, expected, checks, revenue, status: past | now | next }],
  kitchen: { dailyPlan, sold, left, lowStock: [{ id, name, stock }], stopList: [{ id, name, stock, available }], nextBreak, urgent } }
```

Выручка и чеки — из того же расчёта, что `/reports/manager`, кухня — из `/kitchen/overview`. Нагрузка по переменам — чеки в окне 30 минут от начала каждой перемены из `break_plans` на сегодня.

### Схема

Миграция `20261211120000_shifts` (только добавляет): `profiles.last_seen_at`, `shifts` (номер, размен, кто и когда открыл/закрыл, ключи идемпотентности, зафиксированные суммы сверки), `cash_movements` (тип, сумма > 0, основание, ключ идемпотентности). CHECK на статус, тип и суммы, RLS включён.

Postman: `postman/peremena-shifts.postman_collection.json` — профиль, сотрудники, смена целиком (открытие, повтор, внесение, инкассация, закрытие, повтор), мобильная панель, ошибки валидации. Для проверки ролей — переменные `token` (заведующая) и `cashierToken`.

## Офлайн и конфликты (предложение, согласовать с Frontend и аналитиком)

- Повтор запроса с тем же `Idempotency-Key` возвращает текущее состояние и не применяет операцию второй раз. Тот же ключ для другой операции — 409.
- `+N порций` — атомарный `UPDATE ... SET available_quantity = available_quantity + N`, поэтому операции с разных мест складываются и не затирают друг друга.
- Продажа принимается только при открытой смене и если готовых порций хватает, иначе 409 и чек отмечается отклонённым. Время продажи берётся из `createdAt` клиента, но не из будущего и не раньше открытия смены.
- Возврат офлайн-чека идёт в той же очереди после самой продажи, поэтому сервер всегда видит чек раньше его отмены.
- Стоп-лист — «последнее изменение побеждает» по `createdAt` клиента: устаревшая офлайн-операция не применяется (`applied: false`). Время из будущего обрезается до серверного.

## Открытые вопросы

- Роли: `manager` (заведующая — всё, включая сотрудников и историю смен), `cashier` (касса, чеки, своя смена), `cook` (кухня, рецепты). Роли «администратор» в БД нет, её заменяет `manager`.
- Льготы и скидки (этап 3 задачи #13) не делаем по решению команды: в чеке нет скидки, `subtotal` всегда равен `total`. Поле оставлено, чтобы клиенту не пришлось меняться, если льготы вернут.
- Смены как сущности нет: «журнал за смену» — продажи за рабочий день (`BUSINESS_TIMEZONE`).
- `POST /menu/today` возвращает добавленное блюдо (так ждёт фронтенд), полный список — `GET /dishes` и событие `menu:changed`.
- Рекомендации пока заполняются вручную в БД (`break_plans`, `recommendations`), прогноза нет.
- ID блюд — UUID: фронтенду нужно перейти с `number` на `string`.
