const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth, adminOnly } = require('../middleware/auth');

const router = express.Router();

router.use(auth, adminOnly);

router.get('/posts', (req, res) => {
  const { page = 1, limit = 20, blocked, user_id } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  let query = 'SELECT p.*, u.nickname, u.username, u.avatar FROM posts p JOIN users u ON p.user_id = u.id WHERE 1=1';
  const params = [];

  if (blocked !== undefined) { query += ' AND p.is_blocked = ?'; params.push(blocked === 'true' ? 1 : 0); }
  if (user_id) { query += ' AND p.user_id = ?'; params.push(user_id); }

  query += ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), offset);

  const posts = all(query, ...params);
  let countQuery = 'SELECT COUNT(*) as count FROM posts p WHERE 1=1';
  const countParams = [];
  if (blocked !== undefined) { countQuery += ' AND p.is_blocked = ?'; countParams.push(blocked === 'true' ? 1 : 0); }
  if (user_id) { countQuery += ' AND p.user_id = ?'; countParams.push(user_id); }
  const total = get(countQuery, ...countParams);
  res.json({ posts, total: total.count, page: parseInt(page) });
});

router.put('/posts/:id/block', (req, res) => {
  const post = get('SELECT * FROM posts WHERE id = ?', req.params.id);
  if (!post) return res.status(404).json({ error: 'Пост не найден' });
  run('UPDATE posts SET is_blocked = ? WHERE id = ?', post.is_blocked ? 0 : 1, req.params.id);
  res.json({ is_blocked: !post.is_blocked });
});

router.delete('/posts/:id', (req, res) => {
  run('UPDATE posts SET is_deleted = 1 WHERE id = ?', req.params.id);
  res.json({ message: 'Пост удалён' });
});

router.get('/comments', (req, res) => {
  const { page = 1, limit = 20, blocked } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  let query = 'SELECT c.*, u.nickname, u.username, u.avatar, p.content as post_content FROM comments c JOIN users u ON c.user_id = u.id JOIN posts p ON c.post_id = p.id WHERE 1=1';
  const params = [];

  if (blocked !== undefined) { query += ' AND c.is_blocked = ?'; params.push(blocked === 'true' ? 1 : 0); }
  query += ' ORDER BY c.created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), offset);

  const comments = all(query, ...params);
  let countQuery = 'SELECT COUNT(*) as count FROM comments WHERE 1=1';
  const countParams = [];
  if (blocked !== undefined) { countQuery += ' AND is_blocked = ?'; countParams.push(blocked === 'true' ? 1 : 0); }
  const total = get(countQuery, ...countParams);
  res.json({ comments, total: total.count, page: parseInt(page) });
});

router.put('/comments/:id/block', (req, res) => {
  const comment = get('SELECT * FROM comments WHERE id = ?', req.params.id);
  if (!comment) return res.status(404).json({ error: 'Комментарий не найден' });
  run('UPDATE comments SET is_blocked = ? WHERE id = ?', comment.is_blocked ? 0 : 1, req.params.id);
  res.json({ is_blocked: !comment.is_blocked });
});

router.delete('/comments/:id', (req, res) => {
  run('UPDATE comments SET is_deleted = 1 WHERE id = ?', req.params.id);
  res.json({ message: 'Комментарий удалён' });
});

router.get('/users', (req, res) => {
  const { page = 1, limit = 20, q } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  let query = 'SELECT id, nickname, username, phone, avatar, is_verified, is_admin, is_moderator, is_blocked, created_at FROM users WHERE 1=1';
  const params = [];
  if (q) { query += ' AND (username LIKE ? OR nickname LIKE ? OR phone LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), offset);
  const users = all(query, ...params);
  let countQuery = 'SELECT COUNT(*) as count FROM users WHERE 1=1';
  const countParams = [];
  if (q) { countQuery += ' AND (username LIKE ? OR nickname LIKE ? OR phone LIKE ?)'; countParams.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const total = get(countQuery, ...countParams);
  res.json({ users, total: total.count, page: parseInt(page) });
});

router.put('/users/:id/role', (req, res) => {
  const { role } = req.body;
  if (!['admin', 'moderator', 'user'].includes(role)) return res.status(400).json({ error: 'Неверная роль' });
  run('UPDATE users SET is_admin = ?, is_moderator = ? WHERE id = ?', role === 'admin' ? 1 : 0, role === 'moderator' ? 1 : 0, req.params.id);
  res.json({ message: 'Роль обновлена' });
});

router.get('/stats', (req, res) => {
  const users = get('SELECT COUNT(*) as count FROM users');
  const posts = get('SELECT COUNT(*) as count FROM posts WHERE is_deleted = 0');
  const comments = get('SELECT COUNT(*) as count FROM comments WHERE is_deleted = 0');
  const blockedPosts = get('SELECT COUNT(*) as count FROM posts WHERE is_blocked = 1');
  const blockedComments = get('SELECT COUNT(*) as count FROM comments WHERE is_blocked = 1');
  res.json({ users: users.count, posts: posts.count, comments: comments.count, blocked_posts: blockedPosts.count, blocked_comments: blockedComments.count });
});

module.exports = router;
