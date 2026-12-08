# Web — панель управления

React + TypeScript + Vite. Веб-панель «Android Device Companion» — клиент для
v1 API (`/api/v1/*`): сопряжение по коду, диагностика устройств, live-потоки
(экран/камера/микрофон), управление, файлы, SMS, контакты, браузер и записи
звонков.

## Сборка и тесты

```bash
npm install
npm test
npm run build
```

## Запуск

Через Compose сервис `web` собирает статику и раздаёт её Nginx, который
проксирует `/api/` на реальный FastAPI-бэкенд (конфиг `nginx.full.conf`).
Для локальной разработки используйте `npm run dev` (Vite).
