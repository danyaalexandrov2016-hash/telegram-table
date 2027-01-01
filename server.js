const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const SUPER_ADMIN = 'dane7kaaaa';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  const match = raw.split(';').map(c => c.trim()).find(c => c.startsWith(name + '='));
  return match ? decodeURIComponent(match.split('=')[1]) : null;
}

function setAuthCookie(res, userId) {
  res.setHeader('Set-Cookie', `sv_uid=${encodeURIComponent(userId)}; Path=/; Max-Age=31536000; SameSite=Lax`);
}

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

app.get('/ping', (req, res) => res.send('OK'));

app.get('/', (req, res) => {
  const uid = getCookie(req, 'sv_uid');
  if (uid) return res.redirect('/chat');
  res.render('auth', { error: null });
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
    const uid = result.rows[0].id;
    setAuthCookie(res, uid);
    res.send(`<script>
      localStorage.setItem('sv_login', ${JSON.stringify(username)});
      localStorage.setItem('sv_pass', ${JSON.stringify(password)});
      location.href = '/chat';
    </script>`);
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
      `SELECT * FROM users WHERE (username = $1 OR anon_number = $1 OR (LENGTH($2) >= 6 AND regexp_replace(anon_number, '[^0-9]', '', 'g') LIKE '%' || $2)) AND password = $3`,
      [login, cleanPhone, password]
    );
    if (result.rows.length > 0) {
      const user = result.rows[0];
      if (user.username === SUPER_ADMIN && !user.is_admin) {
        await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [user.id]);
      }
      setAuthCookie(res, user.id);
      res.send(`<script>
        localStorage.setItem('sv_login', ${JSON.stringify(user.username)});
        localStorage.setItem('sv_pass', ${JSON.stringify(password)});
        location.href = '/chat';
      </script>`);
    } else {
      res.send(`<script>
        localStorage.removeItem('sv_login');
        localStorage.removeItem('sv_pass');
        location.href = '/?err=1';
      </script>`);
    }
  } catch (e) {
    res.render('auth', { error: 'Ошибка входа: ' + e.message });
  }
});

app.get('/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'sv_uid=; Path=/; Max-Age=0');
  res.send(`<script>
    localStorage.removeItem('sv_login');
    localStorage.removeItem('sv_pass');
    location.href = '/';
  </script>`);
});

app.get('/chat', async (req, res) => {
  try {
    const uid = getCookie(req, 'sv_uid');
    if (!uid) return res.redirect('/');
    const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [uid]);
    if (meRes.rows.length === 0) return res.redirect('/logout');
    const me = meRes.rows[0];

    const contactsRes = await pool.query(
      `SELECT DISTINCT u.id, u.username, u.anon_number, u.is_premium
       FROM users u
       JOIN messages m ON (m.sender_id = u.id AND m.receiver_id = $1) OR (m.receiver_id = u.id AND m.sender_id = $1)
       WHERE u.id != $1`,
      [uid]
    );
    const giftsRes = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [uid]);

    res.render('app', {
      me,
      users: contactsRes.rows || [],
      myGifts: giftsRes.rows || []
    });
  } catch (e) {
    res.status(500).send('<h3>Ошибка загрузки: ' + e.message + '</h3><a href="/logout">Перезайти</a>');
  }
});

app.get('/api/search', async (req, res) => {
  const uid = getCookie(req, 'sv_uid');
  if (!uid) return res.json([]);
  const q = (req.query.q || '').trim().toLowerCase().replace('@', '');
  if (!q) return res.json([]);
  const digits = q.replace(/[^0-9]/g, '');

  const found = await pool.query(
    `SELECT id, username, anon_number, is_premium FROM users
     WHERE id != $1 AND (
       username LIKE $2 OR
       (LENGTH($3) >= 4 AND regexp_replace(anon_number, '[^0-9]', '', 'g') LIKE $4)
     ) LIMIT 15`,
    [uid, '%' + q + '%', digits, '%' + digits + '%']
  );
  res.json(found.rows || []);
});

app.get('/api/chat/:targetId', async (req, res) => {
  const uid = getCookie(req, 'sv_uid');
  if (!uid) return res.status(401).end();
  const targetId = req.params.targetId;
  const msgs = await pool.query(
    `SELECT * FROM messages WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1) ORDER BY created_at ASC`,
    [uid, targetId]
  );
  const gifts = await pool.query('SELECT * FROM user_gifts WHERE user_id = $1', [targetId]);
  res.json({ messages: msgs.rows || [], gifts: gifts.rows || [] });
});

app.post('/api/buy-premium', async (req, res) => {
  const uid = getCookie(req, 'sv_uid');
  if (!uid) return res.status(401).end();
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [uid]);
  const me = meRes.rows[0];
  if (me && me.stars >= 50 && !me.is_premium) {
    await pool.query('UPDATE users SET stars = stars - 50, is_premium = TRUE WHERE id = $1', [me.id]);
    return res.json({ success: true });
  }
  res.json({ success: false, message: 'Нужно 50 Stars' });
});

app.get('/admin', async (req, res) => {
  const uid = getCookie(req, 'sv_uid');
  if (!uid) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [uid]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username !== SUPER_ADMIN)) return res.status(403).send('Доступ запрещен');
  const allUsers = await pool.query('SELECT id, username, anon_number, stars, is_premium, is_admin FROM users ORDER BY id ASC');
  res.render('admin', { me, users: allUsers.rows, msg: null });
});

app.post('/admin/action', async (req, res) => {
  const uid = getCookie(req, 'sv_uid');
  if (!uid) return res.redirect('/');
  const meRes = await pool.query('SELECT * FROM users WHERE id = $1', [uid]);
  const me = meRes.rows[0];
  if (!me || (!me.is_admin && me.username !== SUPER_ADMIN)) return res.status(403).end();

  const targetUsername = (req.body.username || '').trim().toLowerCase().replace('@', '');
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
