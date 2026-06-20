const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDb, all, get, run, exec } = require('../db');
const { JWT_SECRET, auth } = require('../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const QRCode = require('qrcode');
const { sendVerificationEmail, verifyCode } = require('../email');

const router = express.Router();

function generateToken(user) {
  return jwt.sign(
    { userId: user.id, username: user.username, isAdmin: user.is_admin, isModerator: user.is_moderator },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

router.post('/register', (req, res) => {
  const { phone, password, nickname, username } = req.body;
  if (!phone || !password || !nickname || !username) {
    return res.status(400).json({ error: 'Заполните все обязательные поля' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Пароль должен быть минимум 6 символов' });
  }
  if (!username.startsWith('@')) {
    return res.status(400).json({ error: 'Юзернейм должен начинаться с @' });
  }

  const existing = get('SELECT id FROM users WHERE phone = ? OR username = ?', phone, username);
  if (existing) {
    return res.status(409).json({ error: 'Телефон или юзернейм уже заняты' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = run(
    'INSERT INTO users (phone, password_hash, nickname, username) VALUES (?, ?, ?, ?)',
    phone, hash, nickname, username
  );

  const user = get('SELECT * FROM users WHERE id = ?', result.lastInsertRowid);
  const token = generateToken(user);

  run('INSERT INTO sessions (user_id, token) VALUES (?, ?)', user.id, token);

  res.status(201).json({
    token,
    user: {
      id: user.id,
      phone: user.phone,
      nickname: user.nickname,
      username: user.username,
      full_name: user.full_name,
      bio: user.bio,
      avatar: user.avatar,
      is_private: user.is_private
    }
  });
});

router.post('/login', (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !password) {
    return res.status(400).json({ error: 'Введите телефон и пароль' });
  }

  const user = get('SELECT * FROM users WHERE phone = ?', phone);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный телефон или пароль' });
  }

  const token = generateToken(user);
  run('INSERT INTO sessions (user_id, token) VALUES (?, ?)', user.id, token);

  res.json({
    token,
    user: {
      id: user.id,
      phone: user.phone,
      nickname: user.nickname,
      username: user.username,
      full_name: user.full_name,
      bio: user.bio,
      avatar: user.avatar,
      is_private: user.is_private
    }
  });
});

router.get('/me', auth, (req, res) => {
  const user = get('SELECT * FROM users WHERE id = ?', req.userId);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

  const postCount = get('SELECT COUNT(*) as count FROM posts WHERE user_id = ? AND is_deleted = 0', req.userId);
  const followerCount = get('SELECT COUNT(*) as count FROM follows WHERE following_id = ?', req.userId);
  const followingCount = get('SELECT COUNT(*) as count FROM follows WHERE follower_id = ?', req.userId);

  res.json({
    id: user.id,
    phone: user.phone,
    nickname: user.nickname,
    username: user.username,
    full_name: user.full_name,
    bio: user.bio,
    avatar: user.avatar,
    email: user.email,
    is_private: user.is_private,
    is_verified: user.is_verified,
    is_admin: user.is_admin,
    is_moderator: user.is_moderator,
    theme: user.theme,
    language: user.language,
    notifications_likes: user.notifications_likes,
    notifications_comments: user.notifications_comments,
    notifications_follows: user.notifications_follows,
    notifications_messages: user.notifications_messages,
    show_activity_status: user.show_activity_status,
    posts_count: postCount.count,
    followers_count: followerCount.count,
    following_count: followingCount.count,
    created_at: user.created_at
  });
});

router.post('/logout', auth, (req, res) => {
  const header = req.headers.authorization;
  const token = header.split(' ')[1];
  run('DELETE FROM sessions WHERE token = ?', token);
  res.json({ message: 'Выход выполнен' });
});

router.post('/qr/generate', (req, res) => {
  const token = uuidv4();
  run('INSERT INTO qr_sessions (token) VALUES (?)', token);

  const qrData = JSON.stringify({ type: 'login', token });
  QRCode.toDataURL(qrData, (err, url) => {
    if (err) return res.status(500).json({ error: 'Ошибка генерации QR' });
    res.json({ qr: url, token });
  });
});

router.post('/qr/check', (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Требуется токен' });

  const session = get('SELECT * FROM qr_sessions WHERE token = ?', token);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  if (session.status === 'expired') {
    return res.json({ status: 'expired' });
  }

  if (session.status === 'confirmed' && session.user_id) {
    const user = get('SELECT * FROM users WHERE id = ?', session.user_id);
    const authToken = generateToken(user);
    run('INSERT INTO sessions (user_id, token, is_qr) VALUES (?, ?, 1)', user.id, authToken);
    run('DELETE FROM qr_sessions WHERE token = ?', token);
    return res.json({ status: 'confirmed', token: authToken, user: { id: user.id, nickname: user.nickname, username: user.username, avatar: user.avatar } });
  }

  res.json({ status: session.status });
});

router.post('/qr/scan', auth, (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Требуется токен' });

  const session = get('SELECT * FROM qr_sessions WHERE token = ?', token);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  run('UPDATE qr_sessions SET status = ?, user_id = ? WHERE token = ?', 'scanned', req.userId, token);
  res.json({ message: 'QR отсканирован, подтвердите вход' });
});

router.post('/account/delete', auth, (req, res) => {
  const { password } = req.body;
  const user = get('SELECT * FROM users WHERE id = ?', req.userId);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  if (!bcrypt.compareSync(password, user.password_hash)) {
    return res.status(403).json({ error: 'Неверный пароль' });
  }
  run('DELETE FROM sessions WHERE user_id = ?', req.userId);
  run('DELETE FROM users WHERE id = ?', req.userId);
  res.json({ message: 'Аккаунт удалён' });
});

router.post('/email/send', auth, (req, res) => {
  const user = get('SELECT * FROM users WHERE id = ?', req.userId);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  const email = req.body.email || user.email;
  if (!email) return res.status(400).json({ error: 'Email не указан' });
  sendVerificationEmail(email);
  run("UPDATE users SET email = ? WHERE id = ?", email, req.userId);
  res.json({ message: 'Код подтверждения отправлен на email' });
});

router.post('/email/verify', auth, (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ error: 'Укажите email и код' });
  if (!verifyCode(email, code)) return res.status(400).json({ error: 'Неверный или просроченный код' });
  run("UPDATE users SET email_verified = 1 WHERE id = ? AND email = ?", req.userId, email);
  res.json({ message: 'Email подтверждён' });
});

router.post('/oauth/google', (req, res) => {
  const { googleId, email, nickname, avatar } = req.body;
  if (!googleId || !email) return res.status(400).json({ error: 'Нет данных от Google' });
  let user = get('SELECT * FROM users WHERE email = ? OR google_id = ?', email, googleId);
  if (!user) {
    const username = '@' + email.split('@')[0] + Math.random().toString(36).slice(2, 6);
    const hash = bcrypt.hashSync(Math.random().toString(36), 10);
    const result = run(
      'INSERT INTO users (phone, password_hash, nickname, username, email, avatar, google_id, email_verified) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      `google_${googleId}`, hash, nickname || email.split('@')[0], username, email, avatar || '', googleId
    );
    user = get('SELECT * FROM users WHERE id = ?', result.lastInsertRowid);
  }
  const token = generateToken(user);
  run('INSERT INTO sessions (user_id, token) VALUES (?, ?)', user.id, token);
  res.json({ token, user: { id: user.id, nickname: user.nickname, username: user.username, avatar: user.avatar } });
});

router.post('/oauth/apple', (req, res) => {
  const { appleId, email, nickname } = req.body;
  if (!appleId) return res.status(400).json({ error: 'Нет данных от Apple' });
  let user = get('SELECT * FROM users WHERE apple_id = ?', appleId);
  if (!user && email) user = get('SELECT * FROM users WHERE email = ?', email);
  if (!user) {
    const username = '@user' + Math.random().toString(36).slice(2, 8);
    const hash = bcrypt.hashSync(Math.random().toString(36), 10);
    const result = run(
      'INSERT INTO users (phone, password_hash, nickname, username, email, apple_id, email_verified) VALUES (?, ?, ?, ?, ?, ?, 1)',
      `apple_${appleId}`, hash, nickname || 'Apple User', username, email || '', appleId
    );
    user = get('SELECT * FROM users WHERE id = ?', result.lastInsertRowid);
  }
  const token = generateToken(user);
  run('INSERT INTO sessions (user_id, token) VALUES (?, ?)', user.id, token);
  res.json({ token, user: { id: user.id, nickname: user.nickname, username: user.username, avatar: user.avatar } });
});

router.post('/qr/confirm', auth, (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Требуется токен' });

  const session = get('SELECT * FROM qr_sessions WHERE token = ? AND user_id = ?', token, req.userId);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  run('UPDATE qr_sessions SET status = ? WHERE token = ?', 'confirmed', token);
  res.json({ message: 'Вход подтверждён' });
});

router.post('/setup', (req, res) => {
  const existing = get('SELECT id FROM users WHERE is_admin = 1');
  if (existing) return res.status(400).json({ error: 'Админ уже существует' });

  const { phone, password, nickname, username } = req.body;
  if (!phone || !password || !nickname || !username) {
    return res.status(400).json({ error: 'Заполните все поля' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = run(
    'INSERT INTO users (phone, password_hash, nickname, username, is_admin, is_verified, email_verified) VALUES (?, ?, ?, ?, 1, 1, 1)',
    phone, hash, nickname, username
  );
  const user = get('SELECT * FROM users WHERE id = ?', result.lastInsertRowid);
  const token = generateToken(user);
  run('INSERT INTO sessions (user_id, token) VALUES (?, ?)', user.id, token);
  res.status(201).json({ token, user: { id: user.id, nickname: user.nickname, username: user.username, avatar: user.avatar, isAdmin: true } });
});

module.exports = router;
