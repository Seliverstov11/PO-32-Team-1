# Перемена · Backend

NestJS + Prisma 7 + Supabase PostgreSQL. Сейчас: схема БД, API экрана кухни (задача #11), журнал чеков с продажами и возвратами (задача #13), техкарты и отчётность заведующей.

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

- `sales:new` — новый чек (строка журнала).
- `sales:updated` — изменился статус чека (возврат).
- После продажи и возврата также приходят `menu:stock` и `kitchen:overview`.

Пропущенные события клиент догружает после переподключения обычным `GET /sales`.

### Схема

Миграция `20261209120000_sales` только дополняет `sales`: `number` (сквозной номер чека), `synced_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `cancel_key` (уникальный), индексы по `created_at` и `order_items.sale_id`, CHECK на способ оплаты, статус, суммы и количество (`NOT VALID` — старые строки не проверяются). `cashier_id` теперь может быть пустым: в режиме `AUTH_DISABLED` у пользователя нет профиля.

### Postman

Коллекция `postman/peremena-sales.postman_collection.json`: продажа, повтор, журнал с фильтрами, подробности, возврат, повторный возврат. Переменная `baseUrl` (по умолчанию `http://localhost:3000`), токен — в `token`.

## API техкарт и отчётности заведующей

| Метод | Путь | Роли | Что делает |
| --- | --- | --- | --- |
| GET | `/recipes/menu?date=YYYY-MM-DD` | cook, manager | меню на дату с ценой и себестоимостью: `{ date, today, dishes: [{ id, name, category, categoryId, description, price, combo, hasCard, ingredients, cost, margin, marginPct }] }` |
| GET | `/recipes/:dishId` | cook, manager | техкарта: `{ dish, exists, outputGrams, notes, items: [{ ingredientId, name, unit, unitCost, quantity, cost }], cost, margin, marginPct, updatedAt, updatedBy }`; 404 — блюда нет |
| PUT | `/recipes/:dishId` | manager | создать или заменить техкарту: `{ outputGrams?, notes?, items: [{ ingredientId?, name, unit, unitCost, quantity }] }` (1–40 строк) |
| GET | `/ingredients` | cook, manager | справочник ингредиентов `{ id, name, unit, unitCost }` |
| GET | `/categories` | cook, manager | активные категории `{ id, name }` |
| POST | `/dishes` | manager | новое блюдо в каталог `{ name, categoryId, price, description?, menuDate? }`; с `menuDate` сразу попадает в меню на эту дату, 409 — такое название уже есть |
| GET | `/reports/manager` | manager | сводка заведующей (ниже) |

### Техкарты

- `unit` ингредиента — `kg`, `l` или `pcs`, `unitCost` — цена за кг / л / шт. Норма `quantity` — на одну порцию в г / мл / шт (до 2 знаков, например `0.5` яйца).
- Стоимость строки = `quantity / 1000 × unitCost` (для `pcs` — `quantity × unitCost`), себестоимость порции — сумма строк, `margin = price − cost`, `marginPct` — доля от цены. Без техкарты `cost`, `margin`, `marginPct` — `null`.
- Ингредиент ищется по `ingredientId` или по названию без учёта регистра; нового нет — создаётся. Новая `unitCost` обновляет цену ингредиента во всех техкартах; единицу существующего ингредиента сменить нельзя (400). Один ингредиент дважды — 400.
- Это не склад: нет остатков ингредиентов, закупок и списаний. Сохранение техкарты и новое блюдо не меняют `available_quantity` (новое блюдо — 0 порций, кухня добавляет их через `restock`).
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

## Офлайн и конфликты (предложение, согласовать с Frontend и аналитиком)

- Повтор запроса с тем же `Idempotency-Key` возвращает текущее состояние и не применяет операцию второй раз. Тот же ключ для другой операции — 409.
- `+N порций` — атомарный `UPDATE ... SET available_quantity = available_quantity + N`, поэтому операции с разных мест складываются и не затирают друг друга.
- Продажа — свершившийся факт: офлайн-чек принимается, даже если порций уже не хватает (остаток обрезается до 0). Время продажи берётся из `createdAt` клиента, но не из будущего.
- Возврат офлайн-чека идёт в той же очереди после самой продажи, поэтому сервер всегда видит чек раньше его отмены.
- Стоп-лист — «последнее изменение побеждает» по `createdAt` клиента: устаревшая офлайн-операция не применяется (`applied: false`). Время из будущего обрезается до серверного.

## Открытые вопросы

- Матрица ролей выше — черновик, роли новые не вводились. Роли «администратор» в БД нет.
- Льготы и скидки (этап 3 задачи #13) не делаем по решению команды: в чеке нет скидки, `subtotal` всегда равен `total`. Поле оставлено, чтобы клиенту не пришлось меняться, если льготы вернут.
- Смены как сущности нет: «журнал за смену» — продажи за рабочий день (`BUSINESS_TIMEZONE`).
- `POST /menu/today` возвращает добавленное блюдо (так ждёт фронтенд), полный список — `GET /dishes` и событие `menu:changed`.
- Рекомендации пока заполняются вручную в БД (`break_plans`, `recommendations`), прогноза нет.
- ID блюд — UUID: фронтенду нужно перейти с `number` на `string`.
