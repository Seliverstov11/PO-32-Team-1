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

Нужны [Node.js](https://nodejs.org) LTS (20.19+ или 22.12+, npm ставится вместе с ним) и Git. Бэкенд и фронтенд запускаются отдельно, в двух терминалах.

### Быстрый запуск (Windows)

1. Установить [Node.js](https://nodejs.org) LTS и Git, клонировать репозиторий (шаг 1 ниже).
2. Дважды щёлкнуть `start-windows.bat`. При первом запуске он создаст оба `.env` и откроет `backend/.env` в Блокноте — вставить `DATABASE_URL` и `DIRECT_URL` (их выдаёт Backend-разработчик), сохранить и запустить снова.
3. Скрипт сам ставит зависимости, проверяет настройки, запускает бэкенд и фронтенд в одном окне и открывает http://localhost:5173. Остановка — `Ctrl + C` или закрыть окно.

`check-windows.bat` — только проверка: `.env`, часы компьютера, связь с Supabase, тестовый вход, база, профиль сотрудника, и если бэкенд запущен — `/auth/me` и CORS. Каждая ошибка выводится с подсказкой. На Linux/macOS то же самое: `node scripts/start.mjs` и `node scripts/check.mjs`.

Если вход не работает: запустить `check-windows.bat` при работающем бэкенде; причина отказа в токене также пишется в окне бэкенда строкой «Токен отклонён: …».

### Запуск вручную

#### 1. Клонировать репозиторий

```bash
git clone https://github.com/Seliverstov11/PO-32-Team-1.git
cd PO-32-Team-1
git checkout dev
```

#### 2. Файлы `.env`

Файлы `.env` не хранятся в git. Создайте их из примеров:

| Linux / macOS / PowerShell | Windows `cmd` |
| --- | --- |
| `cp backend/.env.example backend/.env` | `copy backend\.env.example backend\.env` |
| `cp frontend/.env.example frontend/.env` | `copy frontend\.env.example frontend\.env` |

- `backend/.env` — строки подключения Supabase (`DATABASE_URL`, `DIRECT_URL`); `SUPABASE_URL` уже указан в примере. Доступы выдаёт Backend-разработчик, в чаты и коммиты их не выкладывать.
- `frontend/.env` — менять ничего не нужно: в примере уже адрес бэкенда и публичный ключ Supabase для входа.

#### 3. Backend (терминал 1)

```bash
cd backend
npm install
npm run start:dev
```

База в Supabase уже настроена: миграции и `npm run db:seed` для общей базы **не запускать** — сид перезаписывает остатки блюд. Настройка своей базы — в [backend/README.md](backend/README.md).

#### 4. Frontend (терминал 2)

```bash
cd frontend
npm install
npm run dev
```

### Адреса

- Frontend: http://localhost:5173
- Backend API: http://localhost:3000

Остановка — `Ctrl + C` в каждом терминале.

### Вход

Вход по email и паролю (Supabase Auth), регистрации нет. Тестовые учётные записи (только для учебной базы; перед передачей проекта заказчику удалить или сменить пароли):

| Роль | Email | Пароль | Разделы |
| --- | --- | --- | --- |
| Заведующая | выдаёт Backend-разработчик | — | все |
| Кассир | `cashier@peremena.test` | `Peremena-a74f25` | Касса, Чеки, Настройки |
| Повар | `cook@peremena.test` | `Peremena-a74f25` | Кухня, Рецепты, Настройки |

Новый сотрудник: Supabase → Authentication → Users → Add user (email, пароль, Auto Confirm User), затем строка в таблице `profiles`: `id` = UID пользователя, `full_name`, `role_id` из таблицы `roles`. Роль и статус потом меняются в разделе «Настройки».

### Windows: частые проблемы

- PowerShell пишет «выполнение сценариев отключено» — один раз выполнить `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` или запускать команды из `cmd`.
- После обновления открывается старая версия страницы — `Ctrl + Shift + R` (старую версию держит service worker PWA).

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
