const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const session = require('express-session');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const SUPER_ADMIN = (process.env.SUPER_ADMIN || 'danya').toLowerCase();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'smartvibe-liquid-glass-secret-2027',
  resave: true,
  saveUninitialized: true
}));

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(100) NOT NULL,
      phone VARCHAR(40) UNIQUE NOT NULL,
      bio VARCHAR(200) DEFAULT '',
      stars INT DEFAULT 0,
      is_premium BOOLEAN DEFAULT FALSE,
      is_admin BOOLEAN DEFAULT FALSE
    );
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      sender_id INT REFERENCES users(id),
      receiver_id INT REFERENCES users(id),
      text TEXT,
      file_data TEXT,
      file_name VARCHAR(255),
      gift_code VARCHAR(50),
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_gifts (
      id SERIAL PRIMARY KEY,
      user_id INT REFERENCES users(id),
      from_username VARCHAR(100),
      gift_name VARCHAR(100),
      gift_code VARCHAR(50)
    );
  `);
  // Безопасная миграция на случай если осталась старая таблица
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(40);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS bio VARCHAR(200) DEFAULT '';
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS gift_code VARCHAR(50);
    ALTER TABLE user_gifts ADD COLUMN IF NOT EXISTS gift_code VARCHAR(50);
  `).catch(() => {});
}
initDB().catch(console.error);

const GIFTS_CATALOG = [
  { code: 'crystal', name: 'Кристалл Вечности', price: 25 },
  { code: 'rocket', name: 'Звездный Корабль', price: 25 },
  { code: 'crown', name: 'Корона Создателя', price: 25 },
  { code: 'cup', name: 'Кубок Чемпиона', price: 25 },
  { code: 'bear', name: 'Плюшевый Медведь', price: 25 },
  { code: 'heart', name: 'Хрустальное Сердце', price: 25 },
  { code: 'lightning', name: 'Разряд Молнии', price: 25 },
  { code: 'diamond', name: 'Синий Бриллиант', price: 25 },
  { code: 'star', name: 'Полярная Звезда', price: 25 },
  { code: 'shield', name: 'Щит Хранителя', price: 25 }
];

app.get('/', (req, res) => {
  if (req.session.userId) return res.redirect('/chat');
  res.render('auth', { error: null });
});

app.post('/register', async (req, res) => {
  try {
    const username = req.body.username.trim().toLowerCase().replace('@', '');
    const phone = req.body.phone.trim();
    const { password } = req.body;
    if (!username || !phone || !password) {
      return res.render('auth', { error: 'Заполните все поля для регистрации' });
    }
    const isAdmin = (username === SUPER_ADMIN);
    const result = await pool.query(
      'INSERT INTO users (username, password, phone, anon_number, stars, is_premium, is_admin) VALUES ($1, $2, $3, $3, 0, FALSE, $4) RETURNING id',
      [username, password, phone, isAdmin]
    ).catch(async () => {
      return await pool.query(
        'INSERT INTO users (username, password, phone, stars, is_premium, is_admin) VALUES ($1, $2, $3, 0, FALSE, $4) RETURNING id',
        [username, password, phone, isAdmin]
      );
    });
    req.session.userId = result.rows[0].id;
    req.session.save(() => res.redirect('/chat'));
  } catch (e) {
    res.render('auth', { error: 'Этот @username или номер телефона уже заняты' });
  }
});

app.post('/login', async (req, res) => {
  try {
    const login = req.body.login.trim().toLowerCase().replace('@', '');
    const { password } = req.body;
    const result = await pool.query(
      'SELECT * FROM users WHERE (LOWER(username) = $1 OR phone = $1)',
      [login]
    );
    if (result.rows.length === 0) {
      return res.render('auth', { error: 'Аккаунт не найден' });
    }
    const user = result.rows[0];
    if (user.password !== password) {
      return res.render('auth', { error: 'Неверный пароль. Доступ отклонен' });
    }
    req.session.userId = user.id;
    if (user.username.toLowerCase() === SUPER_ADMIN && !user.is_admin) {
      await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [user.id]);
    }
    req.session.save(() => res.redirect('/chat'));
  } catch (e) {
    res.render('auth', { error: 'Ошибка входа: ' + e.message });
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

app.get('/chat', async (req, res) => {
  try {
    if (!req.session.userId) return res.redirect('/');
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    if (meRes.rows.length === 0) {
      req.session.destroy();
      return res.redirect('/');
    }
    const me = meRes.rows[0];
    if (!me.phone && me.anon_number) me.phone = me.anon_number;
    const usersRes = await pool.query('SELECT id, username, COALESCE(phone, anon_number) AS phone, bio, is_premium FROM users ORDER BY id ASC');
    const giftsRes = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1 ORDER BY id DESC', [req.session.userId]);
    
    res.render('app', {
      me,
      users: usersRes.rows,
      myGifts: giftsRes.rows,
      catalog: GIFTS_CATALOG
    });
  } catch (e) {
    res.status(500).send('Ошибка загрузки: ' + e.message);
  }
});

app.post('/api/update-profile', async (req, res) => {
  if (!req.session.userId) return res.status(401).end();
  const { bio, phone } = req.body;
  try {
    await pool.query('UPDATE users SET bio = $1, phone = $2 WHERE id = $3', [bio || '', phone, req.session.userId]);
    res.json({ success: true });
  } catch (e) {
    res.json({ success: false, message: 'Номер уже занят или ошибка сохранения' });
  }
});

app.get('/api/chat/:targetId', async (req, res) => {
  if (!req.session.userId) return res.status(401).end();
  const meId = req.session.userId;
  const targetId = req.params.targetId;
  const msgs = await pool.query(
    `SELECT * FROM messages WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1) ORDER BY created_at ASC`,
    [meId, targetId]
  );
  const gifts = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1 ORDER BY id DESC', [targetId]);
  res.json({ messages: msgs.rows, gifts: gifts.rows });
});

app.post('/api/buy-premium', async (req, res) => {
  if (!req.session.userId) return res.status(401).end();
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const me = meRes.rows[0];
  if (me.stars >= 50 && !me.is_premium) {
    await pool.query('UPDATE users SET stars = stars - 50, is_premium = TRUE WHERE id = $1', [me.id]);
    return res.json({ success: true });
  }
  res.json({ success: false, message: 'Недостаточно Stars (нужно 50 Stars)' });
});

app.get('/admin', async (req, res) => {
  if (!req.session.userId) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username.toLowerCase() !== SUPER_ADMIN)) {
    return res.status(403).send('Доступ запрещен');
  }
  const allUsers = await pool.query('SELECT id, username, COALESCE(phone, anon_number) AS phone, stars, is_premium, is_admin FROM users ORDER BY id ASC');
  res.render('admin', { me, users: allUsers.rows, superAdmin: SUPER_ADMIN });
});

app.post('/admin/action', async (req, res) => {
  if (!req.session.userId) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username.toLowerCase() !== SUPER_ADMIN)) return res.status(403).end();

  const targetUsername = req.body.username.trim().toLowerCase().replace('@', '');
  const { action } = req.body;

  // Защита главного создателя от снятия прав
  if (targetUsername === SUPER_ADMIN && (action === 'remove_admin' || action === 'remove_premium')) {
    return res.redirect('/admin');
  }

  if (action === 'make_admin') {
    await pool.query('UPDATE users SET is_admin = TRUE WHERE LOWER(username) = $1', [targetUsername]);
  } else if (action === 'remove_admin') {
    await pool.query('UPDATE users SET is_admin = FALSE WHERE LOWER(username) = $1', [targetUsername]);
  } else if (action === 'give_stars') {
    await pool.query('UPDATE users SET stars = stars + 500 WHERE LOWER(username) = $1', [targetUsername]);
  } else if (action === 'give_premium') {
    await pool.query('UPDATE users SET is_premium = TRUE WHERE LOWER(username) = $1', [targetUsername]);
  } else if (action === 'remove_premium') {
    await pool.query('UPDATE users SET is_premium = FALSE WHERE LOWER(username) = $1', [targetUsername]);
  }
  res.redirect('/admin');
});

io.on('connection', (socket) => {
  socket.on('join', (userId) => socket.join(`user_${userId}`));

  socket.on('send_message', async (data) => {
    const { senderId, receiverId, text, fileData, fileName } = data;
    const saved = await pool.query(
      'INSERT INTO messages (sender_id, receiver_id, text, file_data, file_name) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [senderId, receiverId, text || '', fileData || null, fileName || null]
    );
    io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
  });

  socket.on('send_gift', async (data) => {
    const { senderId, receiverId, giftCode } = data;
    const giftItem = GIFTS_CATALOG.find(g => g.code === giftCode);
    if (!giftItem) return;

    const senderRes = await pool.query('SELECT * FROM users WHERE id = $1', [senderId]);
    const sender = senderRes.rows[0];

    if (sender && sender.stars >= giftItem.price) {
      await pool.query('UPDATE users SET stars = stars - $1 WHERE id = $2', [giftItem.price, senderId]);
      await pool.query(
        'INSERT INTO user_gifts (user_id, from_username, gift_name, gift_code) VALUES ($1, $2, $3, $4)',
        [receiverId, sender.username, giftItem.name, giftItem.code]
      );
      const saved = await pool.query(
        'INSERT INTO messages (sender_id, receiver_id, text, gift_code) VALUES ($1, $2, $3, $4) RETURNING *',
        [senderId, receiverId, `Подарок: ${giftItem.name}`, giftItem.code]
      );
      io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
