const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const mongoose = require("mongoose");
const { Sequelize, DataTypes } = require("sequelize");

const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, MONGO_URL } = process.env;

const sequelize = new Sequelize(DB_NAME, DB_USER, DB_PASSWORD, { dialect: "mysql", host: DB_HOST, port: DB_PORT, logging: false });

const categories = ["Смартфоны", "Ноутбуки", "Наушники", "Часы", "Консоли"];

function checkPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

const User = sequelize.define("user", {
  name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notNull: { msg: "Введите имя" },
      len: { args: [2, 50], msg: "Имя должно содержать от 2 до 50 символов" },
      is: { args: /^[A-Za-zА-Яа-яЁё\s-]+$/, msg: "Имя может содержать только буквы" }
    }
  },
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: { msg: "Пользователь с таким email уже зарегистрирован" },
    validate: {
      notNull: { msg: "Введите email" },
      isEmail: { msg: "Введите корректный email" }
    }
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notNull: { msg: "Введите пароль" },
      len: { args: [6, 100], msg: "Пароль должен содержать не менее 6 символов" },
      hasDigit(value) {
        if (!/\d/.test(value)) throw new Error("Пароль должен содержать хотя бы одну цифру");
      }
    }
  },
  role: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: "customer",
    validate: {
      isIn: { args: [["customer", "admin"]], msg: "Недопустимая роль" }
    }
  }
}, {
  hooks: {
    async beforeCreate(user) {
      user.password = await bcrypt.hash(user.password, 10);
    }
  }
});

const Product = sequelize.define("product", {
  title: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notNull: { msg: "Введите название" },
      len: { args: [2, 100], msg: "Название должно содержать от 2 до 100 символов" }
    }
  },
  category: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notNull: { msg: "Выберите категорию" },
      isIn: { args: [categories], msg: "Выберите категорию из списка" }
    }
  },
  price: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      notNull: { msg: "Введите цену" },
      isInt: { msg: "Цена должна быть целым числом" },
      min: { args: [1], msg: "Цена должна быть больше нуля" }
    }
  },
  stock: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      notNull: { msg: "Введите количество на складе" },
      isInt: { msg: "Количество должно быть целым числом" },
      min: { args: [0], msg: "Количество не может быть отрицательным" }
    }
  },
  description: {
    type: DataTypes.TEXT,
    validate: {
      len: { args: [0, 1000], msg: "Описание должно быть не длиннее 1000 символов" }
    }
  },
  image: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notNull: { msg: "Загрузите изображение товара" }
    }
  }
});

const Order = sequelize.define("order", {
  quantity: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      notNull: { msg: "Укажите количество" },
      isInt: { msg: "Количество должно быть целым числом" },
      min: { args: [1], msg: "Минимальное количество — 1 шт." },
      max: { args: [10], msg: "Максимальное количество в одном заказе — 10 шт." }
    }
  },
  address: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notNull: { msg: "Укажите адрес доставки" },
      len: { args: [5, 200], msg: "Адрес должен содержать от 5 до 200 символов" }
    }
  },
  total: {
    type: DataTypes.INTEGER,
    allowNull: false
  }
});

User.hasMany(Order);
Order.belongsTo(User);
Product.hasMany(Order);
Order.belongsTo(Product);

async function setup() {
  const connection = await mysql.createConnection({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD });
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``);
  await connection.end();
  await sequelize.sync();
  await User.update({ role: "customer" }, { where: { role: "user" } });
  const [admin] = await User.findOrCreate({
    where: { email: "admin@mail.ru" },
    defaults: { name: "Администратор", password: "admin123", role: "admin" }
  });
  if (!admin.password.startsWith("$2")) await admin.update({ password: await bcrypt.hash("admin123", 10) });
  if (await Product.count() === 0) {
    await Product.bulkCreate([
      { title: "Apple iPhone 15", category: "Смартфоны", price: 449990, stock: 5, image: "/images/iphone-15.jpg", description: "Экран 6.1 дюйма, 128 ГБ, камера 48 Мп, разъем USB-C" },
      { title: "Samsung Galaxy S24", category: "Смартфоны", price: 399990, stock: 2, image: "/images/galaxy-s24.jpg", description: "Экран 6.2 дюйма, 256 ГБ, функции Galaxy AI" },
      { title: "Google Pixel 8 Pro", category: "Смартфоны", price: 379990, stock: 6, image: "/images/pixel-8-pro.jpg", description: "Экран 6.7 дюйма, 128 ГБ, процессор Google Tensor G3" },
      { title: "Apple MacBook Air 15", category: "Ноутбуки", price: 699990, stock: 3, image: "/images/macbook-air-15.jpg", description: "Экран 15.3 дюйма, чип Apple M3, 8 ГБ ОЗУ, SSD 256 ГБ" },
      { title: "ASUS Vivobook S15", category: "Ноутбуки", price: 449990, stock: 5, image: "/images/vivobook-s15.jpg", description: "Экран 15.6 дюйма, Intel Core i9, 16 ГБ ОЗУ, SSD 1 ТБ" },
      { title: "Sony WH-1000XM3", category: "Наушники", price: 129990, stock: 4, image: "/images/sony-wh-1000xm3.jpg", description: "Беспроводные, активное шумоподавление, до 30 часов работы" },
      { title: "Apple AirPods Pro 2", category: "Наушники", price: 119990, stock: 10, image: "/images/airpods-pro-2.jpg", description: "Шумоподавление, прозрачный режим, кейс USB-C" },
      { title: "Apple Watch Series 10", category: "Часы", price: 229990, stock: 0, image: "/images/apple-watch-10.png", description: "Корпус 46 мм, GPS, датчик пульса и ЭКГ" },
      { title: "Sony PlayStation 5", category: "Консоли", price: 289990, stock: 3, image: "/images/playstation-5.png", description: "SSD 825 ГБ, поддержка 4K, геймпад DualSense" }
    ]);
  }
}

const SaleProduct = mongoose.model("SaleProduct", new mongoose.Schema({
  title: { type: String, required: true, minlength: 2, maxlength: 100 },
  category: { type: String, required: true, enum: categories },
  price: { type: Number, required: true, min: 1 },
  oldPrice: { type: Number, required: true, min: 1 },
  image: { type: String, required: true }
}, { versionKey: false }));

async function setupMongo() {
  await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 3000 });
  if (await SaleProduct.countDocuments() === 0) {
    await SaleProduct.insertMany([
      { title: "Apple iPhone 15", category: "Смартфоны", price: 399990, oldPrice: 449990, image: "/images/iphone-15.jpg" },
      { title: "Apple MacBook Air 15", category: "Ноутбуки", price: 629990, oldPrice: 699990, image: "/images/macbook-air-15.jpg" },
      { title: "Sony WH-1000XM3", category: "Наушники", price: 99990, oldPrice: 129990, image: "/images/sony-wh-1000xm3.jpg" },
      { title: "Sony PlayStation 5", category: "Консоли", price: 259990, oldPrice: 289990, image: "/images/playstation-5.png" }
    ]);
  }
}

module.exports = { User, Product, Order, SaleProduct, categories, checkPassword, setup, setupMongo };
