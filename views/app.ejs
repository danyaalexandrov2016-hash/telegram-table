const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const SUPER_ADMIN = (process.env.SUPER_ADMIN || 'dane7kaaaa').toLowerCase();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
  store: new pgSession({
    pool: pool,
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET || 'smartvibe-super-secret-2027',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 365 * 24 * 60 * 60 * 1000 }
}));

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(100) NOT NULL,
      anon_number VARCHAR(30) UNIQUE NOT NULL,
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

app.get('/', (req, res) => {
  if (req.session && req.session.userId) return res.redirect('/chat');
  res.render('auth', { error: null });
});

app.get('/api/auto-login', async (req, res) => {
  try {
    const uid = parseInt(req.query.uid, 10);
    if (!uid) return res.json({ ok: false });
    const check = await pool.query('SELECT id FROM users WHERE id = $1', [uid]);
    if (check.rows.length > 0) {
      req.session.userId = check.rows[0].id;
      return req.session.save(() => res.json({ ok: true }));
    }
    res.json({ ok: false });
  } catch (e) {
    res.json({ ok: false });
  }
});

app.post('/register', async (req, res) => {
  try {
    const username = (req.body.username || '').trim().toLowerCase().replace('@', '');
    const password = (req.body.password || '').trim();
    const anon_number = (req.body.anon_number || '').trim();
    if (!username || !password || !anon_number) {
      return res.render('auth', { error: 'Заполните все поля' });
    }
    const isAdmin = (username === SUPER_ADMIN);
    const result = await pool.query(
      'INSERT INTO users (username, password, anon_number, stars, is_admin) VALUES ($1, $2, $3, 0, $4) RETURNING id',
      [username, password, anon_number, isAdmin]
    );
    req.session.userId = result.rows[0].id;
    req.session.save(() => res.redirect('/chat'));
  } catch (e) {
    res.render('auth', { error: 'Этот @username или номер уже заняты' });
  }
});

app.post('/login', async (req, res) => {
  try {
    const login = (req.body.login || '').trim().toLowerCase().replace('@', '');
    const password = (req.body.password || '').trim();
    const cleanPhone = login.replace(/[^0-9]/g, '');
    const result = await pool.query(
      `SELECT * FROM users 
       WHERE (LOWER(username) = $1 OR anon_number = $1 OR (LENGTH($3) >= 5 AND REGEXP_REPLACE(anon_number, '[^0-9]', '', 'g') LIKE '%' || $3)) 
       AND password = $2`,
      [login, password, cleanPhone]
    );
    if (result.rows.length > 0) {
      const user = result.rows[0];
      req.session.userId = user.id;
      if (user.username.toLowerCase() === SUPER_ADMIN && !user.is_admin) {
        await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [user.id]);
      }
      req.session.save(() => res.redirect('/chat'));
    } else {
      res.render('auth', { error: 'Неверный логин или пароль' });
    }
  } catch (e) {
    res.render('auth', { error: 'Ошибка входа: ' + e.message });
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

app.get('/chat', async (req, res) => {
  try {
    if (!req.session || !req.session.userId) return res.redirect('/');
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    if (meRes.rows.length === 0) {
      return req.session.destroy(() => res.redirect('/'));
    }
    const me = meRes.rows[0];
    if (me.username.toLowerCase() === SUPER_ADMIN && !me.is_admin) {
      await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [me.id]);
      me.is_admin = true;
    }

    const contactsRes = await pool.query(
      `SELECT DISTINCT u.id, u.username, u.anon_number, u.is_premium
       FROM users u
       JOIN messages m ON (u.id = m.sender_id OR u.id = m.receiver_id)
       WHERE (m.sender_id = $1 OR m.receiver_id = $1) AND u.id != $1`,
      [me.id]
    );
    const giftsRes = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [me.id]);

    res.render('app', {
      me: me,
      users: contactsRes.rows || [],
      myGifts: giftsRes.rows || []
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Ошибка сервера: ' + e.message);
  }
});

app.get('/api/search', async (req, res) => {
  try {
    if (!req.session || !req.session.userId) return res.status(401).json([]);
    const raw = (req.query.q || '').trim().toLowerCase().replace('@', '');
    if (!raw) return res.json([]);
    const digits = raw.replace(/[^0-9]/g, '');

    let result;
    if (digits.length >= 4) {
      result = await pool.query(
        `SELECT id, username, anon_number, is_premium FROM users 
         WHERE id != $1 AND (LOWER(username) LIKE $2 OR REGEXP_REPLACE(anon_number, '[^0-9]', '', 'g') LIKE $3)
         LIMIT 15`,
        [req.session.userId, `%${raw}%`, `%${digits}%`]
      );
    } else {
      result = await pool.query(
        `SELECT id, username, anon_number, is_premium FROM users 
         WHERE id != $1 AND LOWER(username) LIKE $2
         LIMIT 15`,
        [req.session.userId, `%${raw}%`]
      );
    }
    res.json(result.rows || []);
  } catch (e) {
    res.json([]);
  }
});

app.get('/api/chat/:targetId', async (req, res) => {
  try {
    if (!req.session || !req.session.userId) return res.status(401).end();
    const meId = req.session.userId;
    const targetId = req.params.targetId;
    const msgs = await pool.query(
      `SELECT * FROM messages 
       WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1) 
       ORDER BY created_at ASC`,
      [meId, targetId]
    );
    const gifts = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [targetId]);
    res.json({ messages: msgs.rows || [], gifts: gifts.rows || [] });
  } catch (e) {
    res.json({ messages: [], gifts: [] });
  }
});

app.post('/api/buy-premium', async (req, res) => {
  try {
    if (!req.session || !req.session.userId) return res.status(401).end();
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    const me = meRes.rows[0];
    if (me && me.stars >= 50 && !me.is_premium) {
      await pool.query('UPDATE users SET stars = stars - 50, is_premium = TRUE WHERE id = $1', [me.id]);
      return res.json({ success: true });
    }
    res.json({ success: false, message: 'Нужно 50 Stars' });
  } catch (e) {
    res.json({ success: false, message: 'Ошибка' });
  }
});

app.get('/admin', async (req, res) => {
  try {
    if (!req.session || !req.session.userId) return res.redirect('/');
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    const me = meRes.rows[0];
    if (!me || (!me.is_admin && me.username.toLowerCase() !== SUPER_ADMIN)) {
      return res.status(403).send('Доступ запрещен');
    }
    const allUsers = await pool.query('SELECT id, username, anon_number, stars, is_premium, is_admin FROM users ORDER BY id ASC');
    res.render('admin', { me, users: allUsers.rows, msg: null });
  } catch (e) {
    res.status(500).send('Ошибка админки');
  }
});

app.post('/admin/action', async (req, res) => {
  try {
    if (!req.session || !req.session.userId) return res.redirect('/');
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
    const me = meRes.rows[0];
    if (!me || (!me.is_admin && me.username.toLowerCase() !== SUPER_ADMIN)) return res.status(403).end();

    const targetUsername = (req.body.username || '').trim().toLowerCase().replace('@', '');
    const { action } = req.body;

    if (action === 'make_admin') {
      await pool.query('UPDATE users SET is_admin = TRUE WHERE LOWER(username) = $1', [targetUsername]);
    } else if (action === 'remove_admin' && targetUsername !== SUPER_ADMIN) {
      await pool.query('UPDATE users SET is_admin = FALSE WHERE LOWER(username) = $1', [targetUsername]);
    } else if (action === 'give_stars') {
      await pool.query('UPDATE users SET stars = stars + 1000 WHERE LOWER(username) = $1', [targetUsername]);
    } else if (action === 'give_premium') {
      await pool.query('UPDATE users SET is_premium = TRUE WHERE LOWER(username) = $1', [targetUsername]);
    } else if (action === 'remove_premium') {
      await pool.query('UPDATE users SET is_premium = FALSE WHERE LOWER(username) = $1', [targetUsername]);
    }
    res.redirect('/admin');
  } catch (e) {
    res.redirect('/admin');
  }
});

io.on('connection', (socket) => {
  socket.on('join', (userId) => socket.join(`user_${userId}`));

  socket.on('send_message', async (data) => {
    try {
      const { senderId, receiverId, text, fileData, fileName } = data;
      const saved = await pool.query(
        'INSERT INTO messages (sender_id, receiver_id, text, file_data, file_name) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [senderId, receiverId, text || '', fileData || null, fileName || null]
      );
      io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
    } catch (e) {
      console.error(e);
    }
  });

  socket.on('send_gift', async (data) => {
    try {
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
          [senderId, receiverId, `Подарок: ${giftName}`, giftIcon]
        );
        io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
      }
    } catch (e) {
      console.error(e);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
