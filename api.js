const express = require("express");
const jwt = require("jsonwebtoken");
const { ValidationError, UniqueConstraintError } = require("sequelize");
const { User, Product, Order, checkPassword } = require("./models");

const secret = process.env.JWT_SECRET;
const ratesUrl = "https://open.er-api.com/v6/latest/KZT";
const router = express.Router();

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Аутентификация: токен из заголовка Authorization: Bearer <token>
function authenticate(req, res, next) {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) throw new ApiError(401, "Токен не передан");
  try {
    req.user = jwt.verify(token, secret);
  } catch {
    throw new ApiError(401, "Недействительный или просроченный токен");
  }
  next();
}

// Авторизация: доступ только для перечисленных ролей
function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) throw new ApiError(403, "Недостаточно прав");
    next();
  };
}

function productData(body) {
  const { title, category, price, stock, description, image } = body;
  return { title, category, price, stock, description, image };
}

async function findProduct(id) {
  const product = /^\d+$/.test(id) && await Product.findByPk(id);
  if (!product) throw new ApiError(404, "Товар не найден");
  return product;
}

async function findOrder(req) {
  const order = /^\d+$/.test(req.params.id) && await Order.findByPk(req.params.id);
  if (!order) throw new ApiError(404, "Заказ не найден");
  if (req.user.role !== "admin" && order.userId !== req.user.id) throw new ApiError(403, "Недостаточно прав");
  return order;
}

async function getRates() {
  try {
    const response = await fetch(ratesUrl, { signal: AbortSignal.timeout(5000) });
    const data = await response.json();
    if (!response.ok || data.result !== "success") throw new Error();
    return data.rates;
  } catch {
    throw new ApiError(503, "Сервис курсов валют недоступен. Попробуйте позже");
  }
}

router.use(express.json());
router.use((req, res, next) => {
  req.body ??= {};
  next();
});

// Роль от клиента не принимается: при регистрации всегда customer
router.post("/auth/register", async (req, res) => {
  const { name, email, password } = req.body;
  const user = await User.create({ name, email, password });
  res.status(201).json({ id: user.id, name: user.name, email: user.email, role: user.role });
});

router.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) throw new ApiError(400, "Введите email и пароль");
  const user = await User.findOne({ where: { email: String(email) } });
  if (!user || !(await checkPassword(String(password), user.password))) {
    throw new ApiError(401, "Неверный email или пароль");
  }
  const token = jwt.sign({ id: user.id, role: user.role }, secret, { expiresIn: "1h" });
  res.json({ token });
});

router.get("/profile", authenticate, async (req, res) => {
  const user = await User.findByPk(req.user.id, { attributes: ["id", "name", "email", "role"] });
  if (!user) throw new ApiError(401, "Пользователь не найден");
  res.json(user);
});

router.get("/products", async (req, res) => {
  res.json(await Product.findAll({ order: [["id", "ASC"]] }));
});

router.post("/products", authenticate, authorize("admin"), async (req, res) => {
  res.status(201).json(await Product.create(productData(req.body)));
});

router.put("/products/:id", authenticate, authorize("admin"), async (req, res) => {
  const product = await findProduct(req.params.id);
  res.json(await product.update(productData(req.body)));
});

router.delete("/products/:id", authenticate, authorize("admin"), async (req, res) => {
  const product = await findProduct(req.params.id);
  await product.destroy();
  res.status(204).end();
});

router.get("/products/:id/price", async (req, res) => {
  const product = await findProduct(req.params.id);
  const currency = String(req.query.currency || "USD").toUpperCase();
  const rates = await getRates();
  if (!rates[currency]) throw new ApiError(400, "Неизвестная валюта: " + currency);
  res.json({
    id: product.id,
    title: product.title,
    price: product.price,
    currency: "KZT",
    converted: { currency, rate: rates[currency], price: Math.round(product.price * rates[currency] * 100) / 100 }
  });
});

router.get("/orders", authenticate, async (req, res) => {
  const where = req.user.role === "admin" ? {} : { userId: req.user.id };
  res.json(await Order.findAll({ where, order: [["id", "ASC"]] }));
});

router.post("/orders", authenticate, async (req, res) => {
  const product = await findProduct(String(req.body.productId));
  const order = Order.build({
    quantity: req.body.quantity,
    address: req.body.address,
    total: 0,
    userId: req.user.id,
    productId: product.id
  });
  await order.validate();
  const quantity = Number(order.quantity);
  if (quantity > product.stock) throw new ApiError(409, `Недостаточно товара на складе. Доступно: ${product.stock} шт.`);
  order.total = quantity * product.price;
  await order.save();
  await product.decrement("stock", { by: quantity });
  res.status(201).json(order);
});

router.delete("/orders/:id", authenticate, async (req, res) => {
  const order = await findOrder(req);
  await order.destroy();
  await Product.increment("stock", { by: order.quantity, where: { id: order.productId } });
  res.status(204).end();
});

router.get("/users", authenticate, authorize("admin"), async (req, res) => {
  res.json(await User.findAll({ attributes: ["id", "name", "email", "role"], order: [["id", "ASC"]] }));
});

router.patch("/users/:id/role", authenticate, authorize("admin"), async (req, res) => {
  const user = /^\d+$/.test(req.params.id) && await User.findByPk(req.params.id);
  if (!user) throw new ApiError(404, "Пользователь не найден");
  if (!req.body.role) throw new ApiError(400, "Укажите роль");
  await user.update({ role: req.body.role });
  res.json({ id: user.id, name: user.name, email: user.email, role: user.role });
});

router.use(() => {
  throw new ApiError(404, "Маршрут не найден");
});

router.use((err, req, res, next) => {
  if (err instanceof ValidationError) {
    const status = err instanceof UniqueConstraintError ? 409 : 400;
    const errors = Object.fromEntries(err.errors.map(item => [item.path, item.message]));
    return res.status(status).json({ message: "Ошибка в данных", errors });
  }
  if (!err.status) console.log(err);
  res.status(err.status || 500).json({ message: err.status ? err.message : "Ошибка сервера" });
});

module.exports = router;
