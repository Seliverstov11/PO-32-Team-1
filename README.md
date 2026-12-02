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
Перед запуском необходимо установить:
- Node.js (LTS)
- npm

## Установка и запуск проекта

1. Склонировать репозиторий:

      git clone https://github.com/Seliverstov11/PO-32-Team-1.git
   

2. Перейти в папку проекта:

      cd PO-32-Team-1
   

3. Установить зависимости:

      npm install
   

4. Создать файл .env на основе .env.example и указать параметры подключения к PostgreSQL на Render.

5. Применить миграции Prisma:

      npx prisma migrate deploy
   

6. Запустить Backend и Frontend одной командой:

      npm run dev
   

Адреса приложения

- Frontend: http://localhost:5173
- Backend API: http://localhost:3000

Остановка проекта

Для остановки нажать Ctrl + C.

## Документация
### Стек технологий

### Backend

| Категория | Технология / Инструмент |
| :--- | :--- |
| **Основа** | NestJS + TypeScript |
| **ORM** | Prisma |
| **База данных** | PostgreSQL |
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
| **Кэширование** | Service Worker |

| **Синхронизация данных** | Offline Sync + Outbox Queue |
| **Real-time обновления** | Socket.IO Client |
