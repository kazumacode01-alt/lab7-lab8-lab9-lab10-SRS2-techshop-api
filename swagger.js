const { categories } = require("./models");

const ref = name => ({ $ref: "#/components/schemas/" + name });
const json = (schema, example) => ({ "application/json": { schema, example } });
const ok = (description, schema, example) => ({ description, content: json(schema, example) });
const error = (description, message) => ok(description, ref("Error"), { message });
const invalid = (description, errors) => ok(description, ref("ValidationError"), { message: "Ошибка в данных", errors });
const body = (schema, example) => ({ required: true, content: json(schema, example) });
const id = description => ({ name: "id", in: "path", required: true, description, schema: { type: "integer", example: 1 } });
const bearer = [{ bearerAuth: [] }];

const unauthorized = error("Токен не передан или недействителен", "Токен не передан");
const forbidden = error("Недостаточно прав (роль не admin)", "Недостаточно прав");
const serverError = error("Внутренняя ошибка сервера", "Ошибка сервера");
const noProduct = error("Товар не найден", "Товар не найден");

const date = "2026-12-07T10:00:00.000Z";
const user = { id: 2, name: "Test Customer", email: "customer@mail.ru", role: "customer" };
const product = {
  id: 1,
  title: "Apple iPhone 15",
  category: "Смартфоны",
  price: 449990,
  stock: 5,
  description: "Экран 6.1 дюйма, 128 ГБ, камера 48 Мп, разъем USB-C",
  image: "/images/iphone-15.jpg",
  createdAt: date,
  updatedAt: date
};
const productInput = { title: "Xiaomi 14", category: "Смартфоны", price: 299990, stock: 5, description: "Экран 6.36 дюйма, 256 ГБ", image: "/images/galaxy-s24.jpg" };
const order = { id: 1, quantity: 2, address: "г. Алматы, ул. Абая, 1", total: 899980, userId: 2, productId: 1, createdAt: date, updatedAt: date };

module.exports = {
  openapi: "3.0.3",
  info: {
    title: "TechShop API",
    version: "1.0.0",
    description: "REST API интернет-магазина TechShop: регистрация и вход по JWT, роли admin и customer, заказы, конвертация цен через внешний сервис ExchangeRate-API (open.er-api.com)."
  },
  servers: [{ url: "/api" }],
  tags: [
    { name: "Auth", description: "Регистрация, вход и профиль" },
    { name: "Products", description: "Товары и конвертация цены (внешний API)" },
    { name: "Orders", description: "Заказы: customer — только свои, admin — все" },
    { name: "Users", description: "Пользователи и роли (только admin)" }
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Токен из POST /auth/login" }
    },
    schemas: {
      Error: { type: "object", properties: { message: { type: "string" } } },
      ValidationError: {
        type: "object",
        properties: { message: { type: "string" }, errors: { type: "object", additionalProperties: { type: "string" } } }
      },
      User: {
        type: "object",
        properties: {
          id: { type: "integer" },
          name: { type: "string" },
          email: { type: "string", format: "email" },
          role: { type: "string", enum: ["customer", "admin"] }
        }
      },
      RegisterInput: {
        type: "object",
        required: ["name", "email", "password"],
        properties: {
          name: { type: "string", minLength: 2, maxLength: 50 },
          email: { type: "string", format: "email" },
          password: { type: "string", minLength: 6, description: "Не менее 6 символов и хотя бы одна цифра" }
        }
      },
      LoginInput: {
        type: "object",
        required: ["email", "password"],
        properties: { email: { type: "string", format: "email" }, password: { type: "string" } }
      },
      Product: {
        type: "object",
        properties: {
          id: { type: "integer" },
          title: { type: "string" },
          category: { type: "string", enum: categories },
          price: { type: "integer", description: "Цена в тенге (KZT)" },
          stock: { type: "integer" },
          description: { type: "string", nullable: true },
          image: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" }
        }
      },
      ProductInput: {
        type: "object",
        required: ["title", "category", "price", "stock", "image"],
        properties: {
          title: { type: "string", minLength: 2, maxLength: 100 },
          category: { type: "string", enum: categories },
          price: { type: "integer", minimum: 1 },
          stock: { type: "integer", minimum: 0 },
          description: { type: "string", maxLength: 1000 },
          image: { type: "string" }
        }
      },
      Price: {
        type: "object",
        properties: {
          id: { type: "integer" },
          title: { type: "string" },
          price: { type: "integer" },
          currency: { type: "string" },
          converted: {
            type: "object",
            properties: { currency: { type: "string" }, rate: { type: "number" }, price: { type: "number" } }
          }
        }
      },
      Order: {
        type: "object",
        properties: {
          id: { type: "integer" },
          quantity: { type: "integer" },
          address: { type: "string" },
          total: { type: "integer" },
          userId: { type: "integer" },
          productId: { type: "integer", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" }
        }
      },
      OrderInput: {
        type: "object",
        required: ["productId", "quantity", "address"],
        properties: {
          productId: { type: "integer" },
          quantity: { type: "integer", minimum: 1, maximum: 10 },
          address: { type: "string", minLength: 5, maxLength: 200 }
        }
      },
      RoleInput: {
        type: "object",
        required: ["role"],
        properties: { role: { type: "string", enum: ["customer", "admin"] } }
      }
    }
  },
  paths: {
    "/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Регистрация пользователя",
        description: "Создает пользователя с ролью customer. Пароль хранится в виде bcrypt-хэша. Поле role от клиента игнорируется.",
        requestBody: body(ref("RegisterInput"), { name: "Test Customer", email: "customer@mail.ru", password: "test123" }),
        responses: {
          201: ok("Пользователь создан", ref("User"), user),
          400: invalid("Ошибка валидации", { email: "Введите корректный email" }),
          409: invalid("Email уже занят", { email: "Пользователь с таким email уже зарегистрирован" }),
          500: serverError
        }
      }
    },
    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Вход в систему",
        description: "Проверяет email и пароль и возвращает JWT-токен (действует 1 час).",
        requestBody: body(ref("LoginInput"), { email: "admin@mail.ru", password: "admin123" }),
        responses: {
          200: ok("Успешный вход", { type: "object", properties: { token: { type: "string" } } }, { token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." }),
          400: error("Не указан email или пароль", "Введите email и пароль"),
          401: error("Неверные данные", "Неверный email или пароль"),
          500: serverError
        }
      }
    },
    "/profile": {
      get: {
        tags: ["Auth"],
        summary: "Профиль текущего пользователя",
        security: bearer,
        responses: {
          200: ok("Данные пользователя", ref("User"), user),
          401: unauthorized,
          500: serverError
        }
      }
    },
    "/products": {
      get: {
        tags: ["Products"],
        summary: "Список товаров",
        description: "Доступен всем без авторизации.",
        responses: {
          200: ok("Список товаров", { type: "array", items: ref("Product") }, [product]),
          500: serverError
        }
      },
      post: {
        tags: ["Products"],
        summary: "Добавить товар (admin)",
        security: bearer,
        requestBody: body(ref("ProductInput"), productInput),
        responses: {
          201: ok("Товар создан", ref("Product"), { ...product, ...productInput, id: 10 }),
          400: invalid("Ошибка валидации", { price: "Цена должна быть больше нуля" }),
          401: unauthorized,
          403: forbidden,
          500: serverError
        }
      }
    },
    "/products/{id}": {
      put: {
        tags: ["Products"],
        summary: "Изменить товар (admin)",
        description: "Изменяются только переданные поля.",
        security: bearer,
        parameters: [id("ID товара")],
        requestBody: body(ref("ProductInput"), { price: 279990 }),
        responses: {
          200: ok("Товар изменен", ref("Product"), { ...product, price: 279990 }),
          400: invalid("Ошибка валидации", { stock: "Количество не может быть отрицательным" }),
          401: unauthorized,
          403: forbidden,
          404: noProduct,
          500: serverError
        }
      },
      delete: {
        tags: ["Products"],
        summary: "Удалить товар (admin)",
        security: bearer,
        parameters: [id("ID товара")],
        responses: {
          204: { description: "Товар удален" },
          401: unauthorized,
          403: forbidden,
          404: noProduct,
          500: serverError
        }
      }
    },
    "/products/{id}/price": {
      get: {
        tags: ["Products"],
        summary: "Цена товара в другой валюте (внешний API)",
        description: "Получает актуальный курс KZT из ExchangeRate-API (https://open.er-api.com) и пересчитывает цену товара.",
        parameters: [
          id("ID товара"),
          { name: "currency", in: "query", required: false, description: "Код валюты (ISO 4217)", schema: { type: "string", default: "USD", example: "USD" } }
        ],
        responses: {
          200: ok("Цена пересчитана", ref("Price"), {
            id: 1,
            title: "Apple iPhone 15",
            price: 449990,
            currency: "KZT",
            converted: { currency: "USD", rate: 0.001953, price: 878.83 }
          }),
          400: error("Неизвестная валюта", "Неизвестная валюта: XXX"),
          404: noProduct,
          503: error("Внешний сервис недоступен", "Сервис курсов валют недоступен. Попробуйте позже"),
          500: serverError
        }
      }
    },
    "/orders": {
      get: {
        tags: ["Orders"],
        summary: "Список заказов",
        description: "customer получает только свои заказы, admin — заказы всех пользователей.",
        security: bearer,
        responses: {
          200: ok("Список заказов", { type: "array", items: ref("Order") }, [order]),
          401: unauthorized,
          500: serverError
        }
      },
      post: {
        tags: ["Orders"],
        summary: "Оформить заказ",
        description: "Заказ создается от имени текущего пользователя, остаток товара уменьшается.",
        security: bearer,
        requestBody: body(ref("OrderInput"), { productId: 1, quantity: 2, address: "г. Алматы, ул. Абая, 1" }),
        responses: {
          201: ok("Заказ создан", ref("Order"), order),
          400: invalid("Ошибка валидации", { quantity: "Максимальное количество в одном заказе — 10 шт." }),
          401: unauthorized,
          404: noProduct,
          409: error("Недостаточно товара", "Недостаточно товара на складе. Доступно: 5 шт."),
          500: serverError
        }
      }
    },
    "/orders/{id}": {
      delete: {
        tags: ["Orders"],
        summary: "Отменить заказ",
        description: "customer может отменить только свой заказ, admin — любой. Остаток товара возвращается.",
        security: bearer,
        parameters: [id("ID заказа")],
        responses: {
          204: { description: "Заказ отменен" },
          401: unauthorized,
          403: error("Чужой заказ", "Недостаточно прав"),
          404: error("Заказ не найден", "Заказ не найден"),
          500: serverError
        }
      }
    },
    "/users": {
      get: {
        tags: ["Users"],
        summary: "Список пользователей (admin)",
        security: bearer,
        responses: {
          200: ok("Список пользователей", { type: "array", items: ref("User") }, [{ id: 1, name: "Администратор", email: "admin@mail.ru", role: "admin" }, user]),
          401: unauthorized,
          403: forbidden,
          500: serverError
        }
      }
    },
    "/users/{id}/role": {
      patch: {
        tags: ["Users"],
        summary: "Назначить роль пользователю (admin)",
        security: bearer,
        parameters: [id("ID пользователя")],
        requestBody: body(ref("RoleInput"), { role: "admin" }),
        responses: {
          200: ok("Роль назначена", ref("User"), { ...user, role: "admin" }),
          400: invalid("Роль не указана или недопустима", { role: "Недопустимая роль" }),
          401: unauthorized,
          403: forbidden,
          404: error("Пользователь не найден", "Пользователь не найден"),
          500: serverError
        }
      }
    }
  }
};
