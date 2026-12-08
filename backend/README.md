# Перемена · Backend

NestJS + Prisma 7 + Supabase PostgreSQL. Сейчас: схема БД и API экрана кухни (задача #11).

## Запуск

Нужен Node.js 20.19+.

```bash
cd backend
npm install
cp .env.example .env      # заполнить строки подключения Supabase
npx prisma migrate resolve --applied 0_init  # только если базовые таблицы уже созданы вручную
npx prisma migrate deploy
npm run db:seed           # роли, блюда, меню на сегодня
npm run start:dev
```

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
| GET | `/dishes/catalog` | cook, manager | активные блюда, которых нет в меню дня |
| POST | `/menu/today` | cook, manager | `{ dishId, stock }`; добавить блюдо в меню дня, 409 при повторе |
| GET | `/health` | — | проверка сервера |

`stockState`: `stop` — в стоп-листе или 0 порций, `low` — меньше порога (`settings.low_stock_threshold`, 5), иначе `ok`. `level` — доля остатка 0…1 для индикатора.

Socket.IO (токен в `auth.token`): `menu:stock` — `[{ id, stock, sold, available }]`, `menu:dish` — блюдо целиком, `menu:changed` — всё меню дня, `kitchen:overview` — новая сводка.

## Офлайн и конфликты (предложение, согласовать с Frontend и аналитиком)

- Повтор запроса с тем же `Idempotency-Key` возвращает текущее состояние и не применяет операцию второй раз. Тот же ключ для другой операции — 409.
- `+N порций` — атомарный `UPDATE ... SET available_quantity = available_quantity + N`, поэтому операции с разных мест складываются и не затирают друг друга.
- Стоп-лист — «последнее изменение побеждает» по `createdAt` клиента: устаревшая офлайн-операция не применяется (`applied: false`). Время из будущего обрезается до серверного.

## Открытые вопросы

- Матрица ролей выше — черновик, роли новые не вводились.
- `POST /menu/today` возвращает добавленное блюдо (так ждёт фронтенд), полный список — `GET /dishes` и событие `menu:changed`.
- Рекомендации пока заполняются вручную в БД (`break_plans`, `recommendations`), прогноза нет.
- ID блюд — UUID: фронтенду нужно перейти с `number` на `string`.
