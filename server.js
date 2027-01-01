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

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
  store: new pgSession({
    pool: pool,
    tableName: 'user_sessions',
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET || 'smartvibe-persistent-key-2027',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: false
  }
}));

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(100) NOT NULL,
      phone VARCHAR(30) UNIQUE,
      anon_number VARCHAR(30),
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
  if (req.session.userId) return res.redirect('/chat');
  res.render('auth', { error: null });
});

// Авто-вход для APK/WebView через токен из localStorage
app.post('/api/auto-login', async (req, res) => {
  try {
    const { userId, token } = req.body;
    if (!userId || !token) return res.json({ success: false });
    const result = await pool.query('SELECT id, username, password FROM users WHERE id = $1', [userId]);
    if (result.rows.length > 0) {
      const u = result.rows[0];
      const expected = Buffer.from(`${u.id}:${u.username}:${u.password}`).toString('base64');
      if (token === expected) {
        req.session.userId = u.id;
        return req.session.save(() => res.json({ success: true }));
      }
    }
    res.json({ success: false });
  } catch (e) {
    res.json({ success: false });
  }
});

app.post('/register', async (req, res) => {
  try {
    const username = req.body.username.trim().toLowerCase().replace('@', '');
    const phone = (req.body.phone || req.body.anon_number || '').trim();
    const { password } = req.body;
    if (!username || !password || !phone) {
      return res.render('auth', { error: 'Заполните все поля' });
    }
    const isAdmin = (username === SUPER_ADMIN);
    const result = await pool.query(
      'INSERT INTO users (username, password, phone, anon_number, stars, is_admin) VALUES ($1, $2, $3, $3, 0, $4) RETURNING id, username, password',
      [username, password, phone, isAdmin]
    );
    const u = result.rows[0];
    const token = Buffer.from(`${u.id}:${u.username}:${u.password}`).toString('base64');
    req.session.userId = u.id;
    req.session.save(() => {
      res.send(`<script>
        localStorage.setItem('sv_uid', '${u.id}');
        localStorage.setItem('sv_token', '${token}');
        window.location.href = '/chat';
      </script>`);
    });
  } catch (e) {
    res.render('auth', { error: 'Этот @username или номер уже заняты' });
  }
});

app.post('/login', async (req, res) => {
  try {
    const login = req.body.login.trim().toLowerCase().replace('@', '');
    const { password } = req.body;
    const result = await pool.query(
      'SELECT * FROM users WHERE (username = $1 OR phone = $1 OR anon_number = $1) AND password = $2',
      [login, password]
    );
    if (result.rows.length > 0) {
      const u = result.rows[0];
      req.session.userId = u.id;
      if (u.username === SUPER_ADMIN && !u.is_admin) {
        await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [u.id]);
      }
      const token = Buffer.from(`${u.id}:${u.username}:${u.password}`).toString('base64');
      req.session.save(() => {
        res.send(`<script>
          localStorage.setItem('sv_uid', '${u.id}');
          localStorage.setItem('sv_token', '${token}');
          window.location.href = '/chat';
        </script>`);
      });
    } else {
      res.render('auth', { error: 'Неверный логин или пароль' });
    }
  } catch (e) {
    res.render('auth', { error: 'Ошибка входа: ' + e.message });
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.send(`<script>
      localStorage.removeItem('sv_uid');
      localStorage.removeItem('sv_token');
      window.location.href = '/';
    </script>`);
  });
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
    if (me.username === SUPER_ADMIN && !me.is_admin) {
      await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [me.id]);
      me.is_admin = true;
    }

    const usersRes = await pool.query(`
      SELECT DISTINCT u.id, u.username, u.phone, u.anon_number, u.is_premium
      FROM users u
      JOIN messages m ON (m.sender_id = u.id AND m.receiver_id = $1) OR (m.receiver_id = u.id AND m.sender_id = $1)
      WHERE u.id != $1
    `, [me.id]);

    const giftsRes = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [req.session.userId]);
    
    res.render('app', {
      me: me,
      users: usersRes.rows,
      myGifts: giftsRes.rows
    });
  } catch (e) {
    res.status(500).send('Ошибка загрузки чата: ' + e.message);
  }
});

app.get('/api/search-users', async (req, res) => {
  if (!req.session.userId) return res.status(401).end();
  const q = (req.query.q || '').trim().toLowerCase().replace('@', '');
  if (!q) return res.json([]);
  const found = await pool.query(
    `SELECT id, username, phone, anon_number, is_premium 
     FROM users 
     WHERE id != $1 AND (LOWER(username) LIKE $2 OR LOWER(COALESCE(phone, '')) LIKE $2 OR LOWER(COALESCE(anon_number, '')) LIKE $2)
     LIMIT 20`,
    [req.session.userId, `%${q}%`]
  );
  res.json(found.rows);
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
  res.json({ success: false, message: 'Недостаточно Stars (нужно 50)' });
});

app.get('/admin', async (req, res) => {
  if (!req.session.userId) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username !== SUPER_ADMIN)) return res.status(403).send('Доступ запрещен');
  const allUsers = await pool.query('SELECT id, username, phone, anon_number, stars, is_premium, is_admin FROM users ORDER BY id ASC');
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
  } else if (action === 'remove_admin' && targetUsername !== SUPER_ADMIN) {
    await pool.query('UPDATE users SET is_admin = FALSE WHERE username = $1', [targetUsername]);
  } else if (action === 'give_stars') {
    await pool.query('UPDATE users SET stars = stars + 1000 WHERE username = $1', [targetUsername]);
  } else if (action === 'give_premium') {
    await pool.query('UPDATE users SET is_premium = TRUE WHERE username = $1', [targetUsername]);
  } else if (action === 'remove_premium') {
    await pool.query('UPDATE users SET is_premium = FALSE WHERE username = $1', [targetUsername]);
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
        [senderId, receiverId, `Подарок: ${giftName}`, giftIcon]
      );
      io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
