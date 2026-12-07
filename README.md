# TechShop API

TechShop — интернет-магазин электроники: смартфоны, ноутбуки, наушники, умные часы и игровые консоли. Покупатели просматривают каталог, регистрируются и оформляют заказы, администратор управляет товарами, заказами и ролями пользователей. Цены указаны в тенге, а с помощью внешнего сервиса их можно пересчитать в другую валюту.

Проект выполнен в рамках лабораторных работ №7–10 и СРС №2 и состоит из веб-интерфейса на Handlebars и REST API на Node.js и Express.js.

Возможности API:

- регистрация и вход по JWT, пароли хранятся в виде bcrypt-хэша;
- роли `admin` и `customer` (RBAC): admin управляет всеми ресурсами, customer — только своими заказами;
- интеграция с внешним сервисом курсов валют [ExchangeRate-API](https://open.er-api.com) — пересчет цены товара из тенге в другую валюту;
- интерактивная документация Swagger (OpenAPI 3) по адресу `/api-docs`;
- коллекция Postman с тестами: `techshop.postman_collection.json`.

**Демо:** https://techshop-api-production-26489562.up.railway.app · **Swagger:** https://techshop-api-production-26489562.up.railway.app/api-docs

## Технологии

Node.js 22+, Express 5, Sequelize + MySQL, Mongoose + MongoDB (страница распродажи), jsonwebtoken, bcryptjs, swagger-ui-express, Handlebars (веб-интерфейс).

## Запуск локально

1. Установить и запустить MySQL и MongoDB.
2. Установить зависимости:
   ```bash
   npm install
   ```
3. Создать файл `.env` по образцу `.env.example` и заполнить значения.
4. Запустить сервер:
   ```bash
   npm start
   ```
   База данных `techshop`, таблицы, тестовые товары и администратор создаются автоматически.

- Сайт: http://localhost:3000
- API: http://localhost:3000/api
- Swagger: http://localhost:3000/api-docs

Администратор по умолчанию: `admin@mail.ru` / `admin123`.

## Переменные окружения

| Переменная | Описание |
|---|---|
| `PORT` | Порт сервера (по умолчанию 3000) |
| `DB_HOST`, `DB_PORT` | Адрес и порт MySQL |
| `DB_USER`, `DB_PASSWORD` | Пользователь и пароль MySQL |
| `DB_NAME` | Имя базы данных |
| `MONGO_URL` | Строка подключения MongoDB |
| `JWT_SECRET` | Секрет для подписи JWT |
| `SESSION_SECRET` | Секрет сессий веб-интерфейса |

Файл `.env` не попадает в репозиторий (`.gitignore`), на хостинге переменные задаются в настройках сервиса.

## Endpoints

Базовый путь — `/api`. Защищенные запросы передают заголовок `Authorization: Bearer <token>`.

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| POST | `/auth/register` | все | Регистрация (роль всегда `customer`) |
| POST | `/auth/login` | все | Вход, возвращает JWT |
| GET | `/profile` | авторизованные | Профиль текущего пользователя |
| GET | `/products` | все | Список товаров |
| POST | `/products` | admin | Добавить товар |
| PUT | `/products/:id` | admin | Изменить товар |
| DELETE | `/products/:id` | admin | Удалить товар |
| GET | `/products/:id/price?currency=USD` | все | Цена товара в другой валюте (внешний API) |
| GET | `/orders` | авторизованные | customer — свои заказы, admin — все |
| POST | `/orders` | авторизованные | Оформить заказ |
| DELETE | `/orders/:id` | владелец или admin | Отменить заказ |
| GET | `/users` | admin | Список пользователей |
| PATCH | `/users/:id/role` | admin | Назначить роль (`customer` / `admin`) |

Коды ответов: `200`, `201`, `204` — успех; `400` — ошибка в данных; `401` — нет токена или он недействителен; `403` — недостаточно прав; `404` — ресурс не найден; `409` — конфликт (email занят, нет товара на складе); `500` — ошибка сервера; `503` — внешний сервис курсов валют недоступен.

## Тестирование

Импортировать `techshop.postman_collection.json` в Postman и запустить коллекцию (Run collection). По умолчанию `baseUrl` указывает на задеплоенный API (`https://techshop-api-production-26489562.up.railway.app/api`), для локальной проверки замените его на `http://localhost:3000/api`.
