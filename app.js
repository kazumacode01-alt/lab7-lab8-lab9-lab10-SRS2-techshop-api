const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const hbs = require("hbs");
const multer = require("multer");
const swaggerUi = require("swagger-ui-express");
const { ValidationError, UniqueConstraintError, ConnectionError } = require("sequelize");
const { User, Product, Order, SaleProduct, categories, checkPassword, setup, setupMongo } = require("./models");

const titles = {
  400: "Некорректный запрос",
  401: "Требуется авторизация",
  403: "Доступ запрещен",
  404: "Страница не найдена",
  409: "Конфликт данных",
  422: "Ошибка в данных",
  429: "Слишком много запросов",
  500: "Ошибка сервера",
  503: "Сервис недоступен"
};

class AppError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

function fieldErrors(err, message) {
  const fields = {};
  for (const item of err.errors) fields[item.path] ??= message || item.message;
  return fields;
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof UniqueConstraintError) return new AppError(409, err.message, fieldErrors(err, "Это значение уже используется"));
  if (err instanceof ValidationError) return new AppError(422, "Проверьте правильность заполнения формы", fieldErrors(err));
  if (err instanceof ConnectionError) return new AppError(503, "Сервис временно недоступен. Попробуйте зайти позже");
  if (err.code === "LIMIT_FILE_SIZE") {
    return new AppError(422, "Проверьте правильность заполнения формы", { image: "Размер изображения не должен превышать 5 МБ" });
  }
  console.log(err);
  return new AppError(500, "Что-то пошло не так. Мы уже работаем над исправлением");
}

function errorHandler(err, req, res, next) {
  const error = toAppError(err);
  res.status(error.status);
  if (res.locals.form && [400, 401, 409, 422, 429].includes(error.status)) {
    return res.render(res.locals.form, {
      values: req.body,
      errors: error.fields,
      status: error.status,
      message: error.message
    });
  }
  res.render("error", { status: error.status, title: titles[error.status], message: error.message });
}

const app = express();
const port = process.env.PORT || 3000;
const failedLogins = new Map();
let maintenance = false;

const imageTypes = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };

const upload = multer({
  storage: multer.diskStorage({
    destination: __dirname + "/public/uploads",
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + imageTypes[file.mimetype])
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (imageTypes[file.mimetype]) return cb(null, true);
    cb(new AppError(422, "Проверьте правильность заполнения формы", { image: "Загрузите изображение в формате JPG, PNG или WEBP" }));
  }
});

hbs.registerHelper("eq", (a, b) => String(a) === String(b));
hbs.registerHelper("money", value => Number(value).toLocaleString("ru-RU") + " ₸");
hbs.registerHelper("date", value => new Date(value).toLocaleString("ru-RU"));

app.set("view engine", "hbs");
app.set("views", __dirname + "/views");
app.locals.categories = categories;

app.use(express.static(__dirname + "/public"));
app.use("/bootstrap", express.static(__dirname + "/node_modules/bootstrap/dist"));
app.use("/api", require("./api"));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(require("./swagger")));
app.use(express.urlencoded({ extended: false }));
app.use(session({ secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false }));

function emptyToNull(req, res, next) {
  for (const key in req.body) if (req.body[key] === "") req.body[key] = null;
  next();
}

app.use(emptyToNull);

app.use(async (req, res, next) => {
  if (req.session.userId) {
    req.user = await User.findByPk(req.session.userId, { attributes: ["id", "name", "role"], raw: true });
  }
  res.locals.user = req.user;
  res.locals.maintenance = maintenance;
  next();
});

app.use((req, res, next) => {
  if (maintenance && req.user?.role !== "admin" && req.path !== "/login") {
    throw new AppError(503, "На сайте ведутся технические работы. Пожалуйста, зайдите позже");
  }
  next();
});

function auth(req, res, next) {
  if (!req.user) throw new AppError(401, "Войдите в аккаунт, чтобы открыть эту страницу");
  next();
}

function adminOnly(req, res, next) {
  if (req.user.role !== "admin") throw new AppError(403, "У вас нет доступа к этой странице");
  next();
}

function form(view) {
  return (req, res, next) => {
    res.locals.form = view;
    next();
  };
}

function productData(req) {
  const { title, category, price, stock, description } = req.body;
  const data = { title, category, price, stock, description };
  if (req.file) data.image = "/uploads/" + req.file.filename;
  return data;
}

app.param("id", async (req, res, next, id) => {
  if (!/^\d+$/.test(id)) throw new AppError(400, "Неверный адрес товара");
  const product = await Product.findByPk(id, { raw: true });
  if (!product) throw new AppError(404, "Такого товара нет в каталоге");
  res.locals.product = product;
  next();
});

app.get("/", async (req, res) => {
  const category = req.query.category;
  const products = await Product.findAll({ where: category ? { category } : {}, raw: true });
  res.render("index", { products, category });
});

app.get("/products/:id", (req, res) => {
  res.render("product");
});

app.get("/sale", async (req, res) => {
  if (SaleProduct.db.readyState !== 1) throw new AppError(503, "Распродажа временно недоступна. Попробуйте зайти позже");
  res.render("sale", { products: await SaleProduct.find().lean() });
});

app.post("/products/:id/buy", auth, form("product"), async (req, res) => {
  const product = res.locals.product;
  const order = Order.build({
    quantity: req.body.quantity,
    address: req.body.address,
    total: 0,
    userId: req.user.id,
    productId: product.id
  });
  await order.validate();
  const quantity = Number(order.quantity);
  if (quantity > product.stock) {
    throw new AppError(409, `Недостаточно товара на складе. Доступно: ${product.stock} шт.`);
  }
  order.total = quantity * product.price;
  await order.save();
  await Product.decrement("stock", { by: quantity, where: { id: product.id } });
  res.redirect("/orders");
});

app.get("/orders", auth, async (req, res) => {
  const orders = await Order.findAll({
    where: { userId: req.user.id },
    include: Product,
    order: [["id", "DESC"]],
    raw: true,
    nest: true
  });
  res.render("orders", { orders });
});

app.get("/register", (req, res) => {
  res.render("register");
});

app.post("/register", form("register"), async (req, res) => {
  const { name, email, password } = req.body;
  const user = await User.create({ name, email, password });
  req.session.userId = user.id;
  res.redirect("/");
});

app.get("/login", (req, res) => {
  res.render("login");
});

app.post("/login", form("login"), async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) throw new AppError(400, "Введите email и пароль");
  const fails = failedLogins.get(email) || 0;
  if (fails >= 5) throw new AppError(429, "Слишком много неудачных попыток входа. Попробуйте через минуту");
  const user = await User.findOne({ where: { email } });
  if (!user || !(await checkPassword(password, user.password))) {
    if (fails === 0) setTimeout(() => failedLogins.delete(email), 60000);
    failedLogins.set(email, fails + 1);
    throw new AppError(401, "Неверный email или пароль");
  }
  failedLogins.delete(email);
  req.session.userId = user.id;
  res.redirect("/");
});

app.post("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/"));
});

app.get("/admin", auth, adminOnly, async (req, res) => {
  const products = await Product.findAll({ order: [["id", "ASC"]], raw: true });
  res.render("admin", { products });
});

app.get("/admin/products/new", auth, adminOnly, (req, res) => {
  res.render("product-form");
});

app.post("/admin/products", auth, adminOnly, form("product-form"), upload.single("image"), emptyToNull, async (req, res) => {
  const product = await Product.create(productData(req));
  res.redirect("/products/" + product.id);
});

app.get("/admin/products/:id/edit", auth, adminOnly, (req, res) => {
  res.render("product-form", { values: res.locals.product });
});

app.post("/admin/products/:id", auth, adminOnly, form("product-form"), upload.single("image"), emptyToNull, async (req, res) => {
  await Product.update(productData(req), { where: { id: res.locals.product.id } });
  res.redirect("/products/" + res.locals.product.id);
});

app.post("/admin/maintenance", auth, adminOnly, (req, res) => {
  maintenance = !maintenance;
  res.redirect("/admin");
});

app.use(() => {
  throw new AppError(404, "Такой страницы не существует");
});

app.use(errorHandler);

setupMongo().catch(err => console.log("MongoDB недоступна:", err.message));

setup()
  .then(() => app.listen(port, err => console.log(err ? err.message : "Сервер запущен: http://localhost:" + port)))
  .catch(err => console.log("Не удалось запустить сервер:", err.message));
