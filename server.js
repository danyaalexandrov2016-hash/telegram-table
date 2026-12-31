<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <title>Telegram Web — Вход</title>
  <style>
    body { background: #0e1621; color: #fff; font-family: -apple-system, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
    .card { background: #17212b; padding: 30px; border-radius: 16px; width: 340px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); text-align: center; }
    input { width: 100%; padding: 12px; margin: 8px 0; border-radius: 8px; border: 1px solid #2b5278; background: #242f3d; color: #fff; box-sizing: border-box; }
    button { width: 100%; padding: 12px; margin-top: 10px; border-radius: 8px; border: none; background: #2b5278; color: #fff; font-weight: bold; cursor: pointer; transition: 0.2s; }
    button:hover { background: #3a6d9c; }
    .drum { font-size: 22px; font-weight: bold; color: #64b5f6; background: #0e1621; padding: 14px; border-radius: 10px; margin: 12px 0; letter-spacing: 1px; border: 1px dashed #2b5278; }
    .tabs { display: flex; gap: 10px; margin-bottom: 15px; }
    .tabs button { margin: 0; background: #242f3d; }
    .tabs button.active { background: #2b5278; }
    .error { color: #ff5252; font-size: 14px; margin-bottom: 10px; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Telegram</h2>
    <% if (error) { %><div class="error"><%= error %></div><% } %>
    <div class="tabs">
      <button id="tab-reg" class="active" onclick="showTab('reg')">Регистрация</button>
      <button id="tab-log" onclick="showTab('log')">Вход</button>
    </div>

    <form id="form-reg" action="/register" method="POST">
      <div class="drum" id="drum-display">+888 0000 0000</div>
      <input type="hidden" name="anon_number" id="anon-input" required>
      <button type="button" onclick="spinDrum()" style="background:#1e3a5f; margin-bottom: 10px;">🎰 Крутить барабан (+888)</button>
      <input type="text" name="username" placeholder="Придумайте @username" required>
      <input type="password" name="password" placeholder="Пароль" required>
      <button type="submit">Создать аккаунт</button>
    </form>

    <form id="form-log" action="/login" method="POST" style="display:none;">
      <input type="text" name="login" placeholder="@username или +888 XXXX XXXX" required>
      <input type="password" name="password" placeholder="Пароль" required>
      <button type="submit">Войти</button>
    </form>
  </div>

  <script>
    function showTab(t) {
      document.getElementById('form-reg').style.display = t === 'reg' ? 'block' : 'none';
      document.getElementById('form-log').style.display = t === 'log' ? 'block' : 'none';
      document.getElementById('tab-reg').classList.toggle('active', t === 'reg');
      document.getElementById('tab-log').classList.toggle('active', t === 'log');
    }
    async function spinDrum() {
      const display = document.getElementById('drum-display');
      let ticks = 0;
      const interval = setInterval(() => {
        display.innerText = `+888 ${Math.floor(1000+Math.random()*9000)} ${Math.floor(1000+Math.random()*9000)}`;
        if (++ticks > 10) clearInterval(interval);
      }, 50);
      const res = await fetch('/api/spin-number');
      const data = await res.json();
      setTimeout(() => {
        display.innerText = data.number;
        document.getElementById('anon-input').value = data.number;
      }, 550);
    }
    spinDrum();
  </script>
</body>
</html>
