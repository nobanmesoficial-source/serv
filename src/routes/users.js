const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');
const { paginate } = require('../utils');

const router = express.Router();

router.get('/search', auth, (req, res) => {
  const { q } = req.query;
  if (!q) return res.json({ users: [], total: 0, page: 1, limit: 20 });
  const { page, limit, offset } = paginate(req, 20, 50);
  const count = get(
    `SELECT COUNT(*) as c FROM users
     WHERE (username LIKE ? OR nickname LIKE ? OR full_name LIKE ? OR phone LIKE ?) AND id != ?`,
    `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, req.userId
  );
  const users = all(
    `SELECT id, nickname, username, full_name, avatar, bio, is_verified, is_private
     FROM users
     WHERE (username LIKE ? OR nickname LIKE ? OR full_name LIKE ? OR phone LIKE ?)
     AND id != ?
     ORDER BY is_verified DESC, nickname ASC LIMIT ? OFFSET ?`,
    `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, req.userId, limit, offset
  );
  res.json({ users, total: count.c, page, limit });
});

router.get('/:id', auth, (req, res) => {
  const user = get(
    `SELECT id, nickname, username, full_name, bio, avatar, is_verified, is_private, created_at
     FROM users WHERE id = ?`,
    req.params.id
  );
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

  const postCount = get('SELECT COUNT(*) as count FROM posts WHERE user_id = ? AND is_deleted = 0 AND is_blocked = 0', user.id);
  const followerCount = get('SELECT COUNT(*) as count FROM follows WHERE following_id = ?', user.id);
  const followingCount = get('SELECT COUNT(*) as count FROM follows WHERE follower_id = ?', user.id);

  const isFollowing = get('SELECT id FROM follows WHERE follower_id = ? AND following_id = ?', req.userId, user.id);
  const isFollower = get('SELECT id FROM follows WHERE follower_id = ? AND following_id = ?', user.id, req.userId);

  res.json({ ...user, posts_count: postCount.count, followers_count: followerCount.count, following_count: followingCount.count, is_following: !!isFollowing, is_follower: !!isFollower });
});

router.get('/:id/posts', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const count = get(
    'SELECT COUNT(*) as c FROM posts WHERE user_id = ? AND is_deleted = 0 AND is_blocked = 0',
    req.params.id
  );
  const posts = all(
    `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
     FROM posts p JOIN users u ON p.user_id = u.id
     WHERE p.user_id = ? AND p.is_deleted = 0 AND p.is_blocked = 0
     ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    req.params.id, limit, offset
  );

  const enriched = posts.map(p => {
    const likeCount = get('SELECT COUNT(*) as c FROM likes WHERE post_id = ? AND type = ?', p.id, 'like');
    const dislikeCount = get('SELECT COUNT(*) as c FROM likes WHERE post_id = ? AND type = ?', p.id, 'dislike');
    const commentCount = get('SELECT COUNT(*) as c FROM comments WHERE post_id = ? AND is_deleted = 0', p.id);
    const userLike = get('SELECT type FROM likes WHERE post_id = ? AND user_id = ?', p.id, req.userId);
    return { ...p, likes_count: likeCount.c, dislikes_count: dislikeCount.c, comments_count: commentCount.c, user_like: userLike?.type || null };
  });

  res.json({ posts: enriched, total: count.c, page, limit });
});

router.put('/profile', auth, (req, res) => {
  const { nickname, full_name, bio, email, is_private } = req.body;
  const updates = [];
  const params = [];

  if (nickname !== undefined) { updates.push('nickname = ?'); params.push(nickname); }
  if (full_name !== undefined) { updates.push('full_name = ?'); params.push(full_name); }
  if (bio !== undefined) { updates.push('bio = ?'); params.push(bio); }
  if (email !== undefined) { updates.push('email = ?'); params.push(email); }
  if (is_private !== undefined) { updates.push('is_private = ?'); params.push(is_private ? 1 : 0); }

  if (updates.length === 0) return res.status(400).json({ error: 'Нет данных для обновления' });

  updates.push("updated_at = datetime('now')");
  params.push(req.userId);

  run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, ...params);
  res.json({ message: 'Профиль обновлён' });
});

router.put('/settings', auth, (req, res) => {
  const { theme, language, notifications_likes, notifications_comments, notifications_follows, notifications_messages, show_activity_status } = req.body;
  const updates = [];
  const params = [];

  if (theme !== undefined) { updates.push('theme = ?'); params.push(theme); }
  if (language !== undefined) { updates.push('language = ?'); params.push(language); }
  if (notifications_likes !== undefined) { updates.push('notifications_likes = ?'); params.push(notifications_likes ? 1 : 0); }
  if (notifications_comments !== undefined) { updates.push('notifications_comments = ?'); params.push(notifications_comments ? 1 : 0); }
  if (notifications_follows !== undefined) { updates.push('notifications_follows = ?'); params.push(notifications_follows ? 1 : 0); }
  if (notifications_messages !== undefined) { updates.push('notifications_messages = ?'); params.push(notifications_messages ? 1 : 0); }
  if (show_activity_status !== undefined) { updates.push('show_activity_status = ?'); params.push(show_activity_status ? 1 : 0); }

  if (updates.length === 0) return res.status(400).json({ error: 'Нет данных для обновления' });

  updates.push("updated_at = datetime('now')");
  params.push(req.userId);

  run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, ...params);
  res.json({ message: 'Настройки сохранены' });
});

router.get('/:id/followers', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const count = get('SELECT COUNT(*) as c FROM follows WHERE following_id = ?', req.params.id);
  const followers = all(
    `SELECT u.id, u.nickname, u.username, u.avatar, u.is_verified
     FROM follows f JOIN users u ON f.follower_id = u.id
     WHERE f.following_id = ? ORDER BY f.created_at DESC LIMIT ? OFFSET ?`,
    req.params.id, limit, offset
  );
  res.json({ followers, total: count.c, page, limit });
});

router.get('/:id/following', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const count = get('SELECT COUNT(*) as c FROM follows WHERE follower_id = ?', req.params.id);
  const following = all(
    `SELECT u.id, u.nickname, u.username, u.avatar, u.is_verified
     FROM follows f JOIN users u ON f.following_id = u.id
     WHERE f.follower_id = ? ORDER BY f.created_at DESC LIMIT ? OFFSET ?`,
    req.params.id, limit, offset
  );
  res.json({ following, total: count.c, page, limit });
});

router.put('/avatar', auth, (req, res) => {
  req.upload.single('avatar')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    let avatar = req.body.avatar || '';
    if (req.file) avatar = `/uploads/${req.file.filename}`;
    if (!avatar) return res.status(400).json({ error: 'Требуется файл или avatar URL' });
    run("UPDATE users SET avatar = ?, updated_at = datetime('now') WHERE id = ?", avatar, req.userId);
    res.json({ message: 'Аватар обновлён', avatarUrl: avatar });
  });
});

router.post('/contacts/sync', auth, (req, res) => {
  const { phones } = req.body;
  if (!Array.isArray(phones)) return res.status(400).json({ error: 'Передайте массив телефонов' });

  for (const phone of phones) {
    run('INSERT OR IGNORE INTO contacts (user_id, phone) VALUES (?, ?)', req.userId, phone);
  }

  const placeholders = phones.map(() => '?').join(',');
  const registered = all(
    `SELECT id, nickname, username, avatar, phone FROM users WHERE phone IN (${placeholders})`,
    ...phones
  );

  res.json({ registered });
});

module.exports = router;
