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

### 1. Клонировать репозиторий

```bash
git clone https://github.com/Seliverstov11/PO-32-Team-1.git
cd PO-32-Team-1
git checkout dev
```

### 2. Файлы `.env`

Файлы `.env` не хранятся в git. Создайте их из примеров:

| Linux / macOS / PowerShell | Windows `cmd` |
| --- | --- |
| `cp backend/.env.example backend/.env` | `copy backend\.env.example backend\.env` |
| `cp frontend/.env.example frontend/.env` | `copy frontend\.env.example frontend\.env` |

- `backend/.env` — строки подключения Supabase (`DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`). Доступы выдаёт Backend-разработчик, в чаты и коммиты их не выкладывать.
- `frontend/.env` — `VITE_API_URL=http://localhost:3000`.

### 3. Backend (терминал 1)

```bash
cd backend
npm install
npm run start:dev
```

База в Supabase уже настроена: миграции и `npm run db:seed` для общей базы **не запускать** — сид перезаписывает остатки блюд. Настройка своей базы — в [backend/README.md](backend/README.md).

### 4. Frontend (терминал 2)

```bash
cd frontend
npm install
npm run dev
```

### Адреса

- Frontend: http://localhost:5173
- Backend API: http://localhost:3000

Остановка — `Ctrl + C` в каждом терминале.

### Windows: частые проблемы

- PowerShell пишет «выполнение сценариев отключено» — один раз выполнить `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` или запускать команды из `cmd`.
- После обновления открывается старая версия страницы — `Ctrl + Shift + R` (старую версию держит service worker PWA).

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
