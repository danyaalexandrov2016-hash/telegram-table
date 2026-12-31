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
  secret: 'smartvibe-secret-key-2027',
  resave: true,
  saveUninitialized: true
}));

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(100) NOT NULL,
      anon_number VARCHAR(30) UNIQUE NOT NULL,
      stars INT DEFAULT 100,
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
      gift_icon VARCHAR(50),
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_gifts (
      id SERIAL PRIMARY KEY,
      user_id INT REFERENCES users(id),
      from_username VARCHAR(100),
      gift_name VARCHAR(100),
      gift_icon VARCHAR(50)
    );
  `);
}
initDB().catch(console.error);

async function generateAnonNumber() {
  while (true) {
    const p1 = Math.floor(1000 + Math.random() * 9000);
    const p2 = Math.floor(1000 + Math.random() * 9000);
    const num = `+888 ${p1} ${p2}`;
    const res = await pool.query('SELECT id FROM users WHERE anon_number = $1', [num]);
    if (res.rows.length === 0) return num;
  }
}

app.get('/', (req, res) => {
  if (req.session.userId) return res.redirect('/chat');
  res.render('auth', { error: null });
});

app.get('/api/spin-number', async (req, res) => {
  try {
    const num = await generateAnonNumber();
    res.json({ number: num });
  } catch (e) {
    res.json({ number: `+888 ${Math.floor(1000+Math.random()*9000)} ${Math.floor(1000+Math.random()*9000)}` });
  }
});

app.post('/register', async (req, res) => {
  try {
    const username = req.body.username.trim().toLowerCase().replace('@', '');
    const { password, anon_number } = req.body;
    const isAdmin = (username === SUPER_ADMIN);
    const result = await pool.query(
      'INSERT INTO users (username, password, anon_number, is_admin) VALUES ($1, $2, $3, $4) RETURNING id',
      [username, password, anon_number, isAdmin]
    );
    req.session.userId = result.rows[0].id;
    req.session.save(() => res.redirect('/chat'));
  } catch (e) {
    res.render('auth', { error: 'Ошибка регистрации: ' + e.message });
  }
});

app.post('/login', async (req, res) => {
  try {
    const login = req.body.login.trim().toLowerCase().replace('@', '');
    const { password } = req.body;
    const result = await pool.query(
      'SELECT * FROM users WHERE (username = $1 OR anon_number = $1) AND password = $2',
      [login, password]
    );
    if (result.rows.length > 0) {
      req.session.userId = result.rows[0].id;
      if (result.rows[0].username === SUPER_ADMIN && !result.rows[0].is_admin) {
        await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [result.rows[0].id]);
      }
      req.session.save(() => res.redirect('/chat'));
    } else {
      res.render('auth', { error: 'Неверный логин или пароль' });
    }
  } catch (e) {
    res.render('auth', { error: 'Ошибка входа: ' + e.message });
  }
});

app.get('/chat', async (req, res) => {
  try {
    if (!req.session.userId) return res.redirect('/');
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    if (meRes.rows.length === 0) {
      req.session.destroy();
      return res.redirect('/');
    }
    const usersRes = await pool.query('SELECT id, username, anon_number, is_premium FROM users');
    const giftsRes = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [req.session.userId]);
    
    res.render('app', {
      me: meRes.rows[0],
      users: usersRes.rows,
      myGifts: giftsRes.rows
    });
  } catch (e) {
    res.status(500).send('Ошибка загрузки чата: ' + e.message);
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
  const gifts = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [targetId]);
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
  res.json({ success: false, message: 'Нужно 50 Stars' });
});

app.get('/admin', async (req, res) => {
  if (!req.session.userId) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username !== SUPER_ADMIN)) return res.status(403).send('Доступ запрещен');
  const allUsers = await pool.query('SELECT id, username, anon_number, stars, is_premium, is_admin FROM users ORDER BY id ASC');
  res.render('admin', { me, users: allUsers.rows, msg: null });
});

app.post('/admin/action', async (req, res) => {
  if (!req.session.userId) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username !== SUPER_ADMIN)) return res.status(403).end();

  const targetUsername = req.body.username.trim().toLowerCase().replace('@', '');
  const { action } = req.body;

  if (action === 'make_admin') {
    await pool.query('UPDATE users SET is_admin = TRUE WHERE username = $1', [targetUsername]);
  } else if (action === 'give_stars') {
    await pool.query('UPDATE users SET stars = stars + 1000 WHERE username = $1', [targetUsername]);
  } else if (action === 'give_premium') {
    await pool.query('UPDATE users SET is_premium = TRUE WHERE username = $1', [targetUsername]);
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
    const { senderId, receiverId, giftName, giftIcon, price } = data;
    const senderRes = await pool.query('SELECT * FROM users WHERE id = $1', [senderId]);
    const sender = senderRes.rows[0];

    if (sender && sender.stars >= price) {
      await pool.query('UPDATE users SET stars = stars - $1 WHERE id = $2', [price, senderId]);
      await pool.query(
        'INSERT INTO user_gifts (user_id, from_username, gift_name, gift_icon) VALUES ($1, $2, $3, $4)',
        [receiverId, sender.username, giftName, giftIcon]
      );
      const saved = await pool.query(
        'INSERT INTO messages (sender_id, receiver_id, text, gift_icon) VALUES ($1, $2, $3, $4) RETURNING *',
        [senderId, receiverId, `Подарил(а): ${giftName}`, giftIcon]
      );
      io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
