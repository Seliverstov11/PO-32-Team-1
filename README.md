# PO-32-Team-1
Учебная практика «Команда разработки».
Заказчик: . Срок: 18.12.2026.

## Состав команды
| Участник | Роль |
|----------|------|
|   Конкин Данил   | Тимлид / Руководитель проекта (PM) |
|    Гиревой Дмитрий  | Бизнес-аналитик / Технический писатель |
|    Фомин Андрей  | UI/UX-дизайнер |
|    Кучер Артём  | Backend-разработчик |
|    Уразбай Нурсаят  | Frontend-разработчик |
|    Козлов Владислав  |  QA-инженер (тестировщик) |


## Запуск проекта

Бэкенд и фронтенд запускаются одним скриптом в одном окне: он создаёт `.env`, ставит зависимости, проверяет настройки и открывает кассу в браузере.

### Что нужно

- [Node.js](https://nodejs.org) LTS 22.12+ (подойдёт и 20.19+), npm ставится вместе с ним;
- Git;
- строки подключения к базе `DATABASE_URL` и `DIRECT_URL` — их выдаёт Backend-разработчик. В чаты и коммиты не выкладывать.

Клонировать репозиторий (работаем в ветке `dev`):

```bash
git clone https://github.com/Seliverstov11/PO-32-Team-1.git
cd PO-32-Team-1
git checkout dev
```

### Windows

1. Дважды щёлкнуть `start-windows.bat` в корне репозитория.
2. При первом запуске скрипт создаст `backend/.env` и `frontend/.env` и откроет `backend/.env` в Блокноте. Вставить `DATABASE_URL` и `DIRECT_URL`, сохранить, закрыть окно скрипта и снова запустить `start-windows.bat`.
3. Дальше всё само: установка зависимостей (первый раз — несколько минут), проверка, запуск бэкенда и фронтенда, браузер с http://localhost:5173.

Остановка — `Ctrl + C` в окне скрипта или просто закрыть окно.

`check-windows.bat` — только проверка, без запуска.

### Linux / macOS

```bash
node scripts/start.mjs
```

При первом запуске скрипт создаст `backend/.env` и `frontend/.env` и остановится: вписать в `backend/.env` значения `DATABASE_URL` и `DIRECT_URL` и запустить команду снова. Дальше — как в Windows: зависимости, проверка, оба сервера в одном терминале, браузер с http://localhost:5173. Остановка — `Ctrl + C`.

Только проверка, без запуска: `node scripts/check.mjs`.

### Проверка

Скрипт проверки показывает каждый пункт с ✓ / ✗ и подсказкой, что исправить:

- версия Node.js, заполненность `backend/.env` и `frontend/.env`, установленные зависимости;
- связь с Supabase и точность часов компьютера (сбитые часы ломают вход);
- тестовый вход кассиром, подключение к базе, профиль сотрудника;
- если бэкенд запущен — `/auth/me` и CORS.

`start` запускает проверку сам; при ошибках серверы всё равно стартуют, чтобы было видно, что именно сломано.

### Адреса

- Касса (фронтенд): http://localhost:5173
- Backend API: http://localhost:3000 (проверка: http://localhost:3000/health)

### Вход

Вход по email и паролю (Supabase Auth), регистрации нет. Тестовые учётные записи (только для учебной базы; перед передачей проекта заказчику удалить или сменить пароли):

| Роль | Email | Пароль | Разделы |
| --- | --- | --- | --- |
| Заведующая | выдаёт Backend-разработчик | — | все |
| Кассир | `cashier@peremena.test` | `Peremena-a74f25` | Касса, Чеки, Настройки |
| Повар | `cook@peremena.test` | `Peremena-a74f25` | Кухня, Рецепты, Настройки |

Новый сотрудник: Supabase → Authentication → Users → Add user (email, пароль, Auto Confirm User), затем строка в таблице `profiles`: `id` = UID пользователя, `full_name`, `role_id` из таблицы `roles`. Роль и статус потом меняются в разделе «Настройки».

### Если не работает

| Что видно | Что делать |
| --- | --- |
| «Сервер кассы не отвечает» на форме входа | бэкенд не запущен или упал — смотреть строки `backend` в окне скрипта |
| «Сервер кассы не принял вход» | причина — в окне скрипта, строка `Токен отклонён: …` (не тот `SUPABASE_URL`, сбитые часы, лишний `SUPABASE_JWT_SECRET`) |
| «Неверный email или пароль» | проверить учётные данные; тестовые — в таблице выше |
| `Port 5173 is already in use` | закрыть другое окно с кассой или `npm run dev` |
| Windows: «Node.js not found» | установить Node.js LTS и перезапустить `start-windows.bat` |
| PowerShell: «выполнение сценариев отключено» | запускать `.bat` двойным щелчком или из `cmd`; либо один раз `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| После обновления открылась старая версия | `Ctrl + Shift + R` (старую версию держит service worker PWA) |

В любой непонятной ситуации — запустить проверку при работающем бэкенде.

### Запуск вручную (два терминала)

Если скрипт не подходит:

```bash
cp backend/.env.example backend/.env     # Windows cmd: copy backend\.env.example backend\.env
cp frontend/.env.example frontend/.env   # Windows cmd: copy frontend\.env.example frontend\.env
```

В `backend/.env` вписать `DATABASE_URL` и `DIRECT_URL`; `SUPABASE_URL` и весь `frontend/.env` уже заполнены. `.env` создаются до `npm install` — без них установка бэкенда падает.

```bash
# терминал 1
cd backend
npm install
npm run start:dev
```

```bash
# терминал 2
cd frontend
npm install
npm run dev
```

База в Supabase уже настроена: миграции и `npm run db:seed` для общей базы **не запускать** — сид перезаписывает остатки блюд. Настройка своей базы — в [backend/README.md](backend/README.md).

## Деплой на Render

Все адреса и ключи задаются переменными окружения, код при переезде не меняется.

**Backend — Web Service**, Root Directory `backend`:
- Build Command: `npm install && npm run build`
- Start Command: `npm start`
- Переменные — как в `backend/.env.example`: `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `CORS_ORIGIN` (адрес фронтенда на Render), `BUSINESS_TIMEZONE=Asia/Almaty`, `AUTH_DISABLED=false`, `DB_POOL_MAX=5`. `PORT` Render задаёт сам.

**Frontend — Static Site**, Root Directory `frontend`:
- Build Command: `npm install && npm run build`
- Publish Directory: `dist`
- Переменные: `VITE_API_URL` (адрес бэкенда на Render), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

**Передача Supabase заказчику:**
- проще всего — перенести проект в организацию заказчика (Supabase → Project Settings → General → Transfer project): адрес, ключи, данные и пользователи сохраняются, на Render ничего менять не нужно;
- если у заказчика новый проект — `npx prisma migrate deploy` и `npm run db:seed` на чистой базе, завести сотрудников и заменить адреса и ключи в переменных Render и в `frontend/.env.example`.

## Документация
### Стек технологий

### Backend

| Категория | Технология / Инструмент |
| :--- | :--- |
| **Основа** | NestJS + TypeScript |
| **ORM** | Prisma |
| **База данных** | Supabase |
| **API** | REST API (NestJS) |
| **Real-time обновления** | Socket.IO |
| **Авторизация и доступ** | JWT + RBAC (NestJS) |
| **Валидация данных** | class-validator |
| **Тестирование API** | Postman |
| **Хостинг** | Render |

### Frontend

| Категория | Технология / Инструмент |
| :--- | :--- |
| **Основа** | React + TypeScript |
| **Сборщик** | Vite |
| **PWA** | Vite PWA / Workbox |
| **Управление состоянием** | Zustand |
| **Офлайн-хранение** | IndexedDB |
| **Кэширование** | Service Worker |
| **Синхронизация данных** | Offline Sync + Outbox Queue |
| **Real-time обновления** | Socket.IO Client |
