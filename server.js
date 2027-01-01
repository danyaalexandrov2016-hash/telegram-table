const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const SUPER_ADMIN = 'dane7kaaaa';

const GIFTS_CATALOG = [
  { id: 'bear', name: 'Плюшевый мишка', price: 25 },
  { id: 'rocket', name: 'Звёздная ракета', price: 25 },
  { id: 'crystal', name: 'Синий кристалл', price: 25 },
  { id: 'crown', name: 'Корона лидера', price: 25 },
  { id: 'fire', name: 'Вечный огонь', price: 25 },
  { id: 'star', name: 'Золотая звезда', price: 25 },
  { id: 'heart', name: 'Хрустальное сердце', price: 25 },
  { id: 'bolt', name: 'Молния', price: 25 },
  { id: 'shield', name: 'Щит хранителя', price: 25 },
  { id: 'trophy', name: 'Кубок чемпиона', price: 25 }
];

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
  store: new pgSession({
    pool: pool,
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET || 'smartvibe-ultra-secret-2027',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 365 * 24 * 60 * 60 * 1000
  }
}));

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(100) NOT NULL,
      anon_number VARCHAR(50) UNIQUE NOT NULL,
      stars INT DEFAULT 0,
      is_premium BOOLEAN DEFAULT FALSE,
      is_admin BOOLEAN DEFAULT FALSE,
      auth_token VARCHAR(128)
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_token VARCHAR(128);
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

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
    return '7' + digits.slice(1);
  }
  return digits;
}

app.get('/', (req, res) => {
  if (req.session.userId) return res.redirect('/chat');
  res.render('auth', { error: null });
});

app.get('/auto-login', async (req, res) => {
  try {
    const { uid, token } = req.query;
    if (!uid || !token) return res.redirect('/');
    const result = await pool.query('SELECT * FROM users WHERE id = $1 AND auth_token = $2', [uid, token]);
    if (result.rows.length > 0) {
      req.session.userId = result.rows[0].id;
      return req.session.save(() => res.redirect('/chat'));
    }
    res.redirect('/');
  } catch (e) {
    res.redirect('/');
  }
});

app.post('/register', async (req, res) => {
  try {
    const username = req.body.username.trim().toLowerCase().replace(/^@+/, '');
    const password = req.body.password.trim();
    const rawPhone = (req.body.anon_number || '').trim();
    if (!username || !password || !rawPhone) {
      return res.render('auth', { error: 'Заполните все поля' });
    }
    const isAdmin = (username === SUPER_ADMIN);
    const token = crypto.randomBytes(32).toString('hex');
    const result = await pool.query(
      'INSERT INTO users (username, password, anon_number, stars, is_premium, is_admin, auth_token) VALUES ($1, $2, $3, 0, FALSE, $4, $5) RETURNING id',
      [username, password, rawPhone, isAdmin, token]
    );
    req.session.userId = result.rows[0].id;
    req.session.save(() => {
      res.send(`<script>
        try {
          localStorage.setItem('sv_uid', '${result.rows[0].id}');
          localStorage.setItem('sv_token', '${token}');
        } catch(e) {}
        window.location.href = '/chat';
      </script>`);
    });
  } catch (e) {
    res.render('auth', { error: 'Этот @username или номер уже заняты' });
  }
});

app.post('/login', async (req, res) => {
  try {
    const loginRaw = req.body.login.trim();
    const loginClean = loginRaw.toLowerCase().replace(/^@+/, '');
    const loginDigits = normalizePhone(loginRaw);
    const password = req.body.password.trim();

    const result = await pool.query(
      `SELECT * FROM users WHERE password = $1 AND (
        LOWER(REPLACE(username, '@', '')) = $2
        OR LOWER(anon_number) = $2
        OR ($3 <> '' AND REGEXP_REPLACE(anon_number, '[^0-9]', '', 'g') LIKE '%' || $3)
      )`,
      [password, loginClean, loginDigits]
    );

    if (result.rows.length > 0) {
      const user = result.rows[0];
      let token = user.auth_token;
      if (!token) {
        token = crypto.randomBytes(32).toString('hex');
        await pool.query('UPDATE users SET auth_token = $1 WHERE id = $2', [token, user.id]);
      }
      if (user.username === SUPER_ADMIN && !user.is_admin) {
        await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [user.id]);
      }
      req.session.userId = user.id;
      req.session.save(() => {
        res.send(`<script>
          try {
            localStorage.setItem('sv_uid', '${user.id}');
            localStorage.setItem('sv_token', '${token}');
          } catch(e) {}
          window.location.href = '/chat';
        </script>`);
      });
    } else {
      res.render('auth', { error: 'Неверный логин, номер или пароль' });
    }
  } catch (e) {
    res.render('auth', { error: 'Ошибка входа: ' + e.message });
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.send(`<script>
      try {
        localStorage.removeItem('sv_uid');
        localStorage.removeItem('sv_token');
      } catch(e) {}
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

    const contactsRes = await pool.query(
      `SELECT DISTINCT u.id, u.username, u.anon_number, u.is_premium
       FROM users u
       JOIN messages m ON (m.sender_id = u.id AND m.receiver_id = $1) OR (m.receiver_id = u.id AND m.sender_id = $1)
       WHERE u.id <> $1`,
      [me.id]
    );

    const giftsRes = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [me.id]);

    res.render('app', {
      me: me,
      users: contactsRes.rows,
      myGifts: giftsRes.rows,
      catalog: GIFTS_CATALOG
    });
  } catch (e) {
    res.status(500).send('Ошибка загрузки чата: ' + e.message);
  }
});

app.get('/api/search', async (req, res) => {
  try {
    if (!req.session.userId) return res.status(401).json([]);
    const raw = String(req.query.q || '').trim();
    if (!raw) return res.json([]);

    const cleanText = raw.toLowerCase().replace(/^@+/, '');
    const digits = normalizePhone(raw);

    let queryText = `
      SELECT id, username, anon_number, is_premium
      FROM users
      WHERE id <> $1 AND (
        LOWER(REPLACE(username, '@', '')) LIKE $2
        OR LOWER(anon_number) LIKE $2
    `;
    const params = [req.session.userId, `%${cleanText}%`];

    if (digits.length >= 4) {
      queryText += ` OR REGEXP_REPLACE(anon_number, '[^0-9]', '', 'g') LIKE $3`;
      params.push(`%${digits}%`);
    }
    queryText += `) LIMIT 15`;

    const result = await pool.query(queryText, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json([]);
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
  res.json({ success: false, message: 'Недостаточно Stars (нужно 50)' });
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

  const targetUsername = req.body.username.trim().toLowerCase().replace(/^@+/, '');
  const { action } = req.body;

  if (action === 'make_admin') {
    await pool.query('UPDATE users SET is_admin = TRUE WHERE username = $1', [targetUsername]);
  } else if (action === 'remove_admin' && targetUsername !== SUPER_ADMIN) {
    await pool.query('UPDATE users SET is_admin = FALSE WHERE username = $1', [targetUsername]);
  } else if (action === 'give_stars') {
    const amount = parseInt(req.body.amount, 10) || 100;
    await pool.query('UPDATE users SET stars = stars + $1 WHERE username = $2', [amount, targetUsername]);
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
    const { senderId, receiverId, giftId } = data;
    const gift = GIFTS_CATALOG.find(g => g.id === giftId);
    if (!gift) return;
    const senderRes = await pool.query('SELECT * FROM users WHERE id = $1', [senderId]);
    const sender = senderRes.rows[0];

    if (sender && sender.stars >= gift.price) {
      await pool.query('UPDATE users SET stars = stars - $1 WHERE id = $2', [gift.price, senderId]);
      await pool.query(
        'INSERT INTO user_gifts (user_id, from_username, gift_name, gift_icon) VALUES ($1, $2, $3, $4)',
        [receiverId, sender.username, gift.name, gift.id]
      );
      const saved = await pool.query(
        'INSERT INTO messages (sender_id, receiver_id, text, gift_icon) VALUES ($1, $2, $3, $4) RETURNING *',
        [senderId, receiverId, `Подарок: ${gift.name}`, gift.id]
      );
      io.to(`user_${receiverId}`).to(`user_${senderId}`).emit('new_message', saved.rows[0]);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
