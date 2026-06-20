const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');
const { paginate } = require('../utils');

const router = express.Router();

router.post('/', auth, (req, res) => {
  req.upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const content = req.body.content || '';
    let image_url = req.body.image_url || '';
    if (req.file) image_url = `/uploads/${req.file.filename}`;
    if (!content && !image_url) {
      return res.status(400).json({ error: 'Добавьте текст или фото' });
    }
    const result = run('INSERT INTO posts (user_id, content, image_url) VALUES (?, ?, ?)', req.userId, content, image_url);
    const post = get(
      `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
       FROM posts p JOIN users u ON p.user_id = u.id WHERE p.id = ?`,
      result.lastInsertRowid
    );
    res.status(201).json(post);
  });
});

router.put('/:id', auth, (req, res) => {
  const post = get('SELECT * FROM posts WHERE id = ?', req.params.id);
  if (!post) return res.status(404).json({ error: 'Пост не найден' });
  if (post.user_id !== req.userId) return res.status(403).json({ error: 'Нет прав' });

  req.upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const { content } = req.body;
    let image_url = req.body.image_url;
    if (req.file) image_url = `/uploads/${req.file.filename}`;

    const updates = [];
    const params = [];
    if (content !== undefined) { updates.push('content = ?'); params.push(content); }
    if (image_url !== undefined) { updates.push('image_url = ?'); params.push(image_url); }
    if (updates.length === 0) return res.status(400).json({ error: 'Нет данных для обновления' });

    updates.push("updated_at = datetime('now')");
    params.push(req.params.id);
    run(`UPDATE posts SET ${updates.join(', ')} WHERE id = ?`, ...params);

    const updated = get(
      `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
       FROM posts p JOIN users u ON p.user_id = u.id WHERE p.id = ?`,
      req.params.id
    );
    res.json(updated);
  });
});

router.delete('/:id', auth, (req, res) => {
  const post = get('SELECT * FROM posts WHERE id = ?', req.params.id);
  if (!post) return res.status(404).json({ error: 'Пост не найден' });
  if (post.user_id !== req.userId) return res.status(403).json({ error: 'Нет прав' });
  run('UPDATE posts SET is_deleted = 1 WHERE id = ?', req.params.id);
  res.json({ message: 'Пост удалён' });
});

router.get('/feed', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const following = all('SELECT following_id FROM follows WHERE follower_id = ?', req.userId);
  const ids = following.map(f => f.following_id);

  if (ids.length === 0) {
    const count = get('SELECT COUNT(*) as c FROM posts WHERE is_deleted = 0 AND is_blocked = 0');
    const posts = all(
      `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
       FROM posts p JOIN users u ON p.user_id = u.id
       WHERE p.is_deleted = 0 AND p.is_blocked = 0
       ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
      limit, offset
    );
    return res.json({ posts: enrichPosts(posts, req.userId), total: count.c, page, limit });
  }

  const placeholders = ids.map(() => '?').join(',');
  const count = get(
    `SELECT COUNT(*) as c FROM posts p
     WHERE p.user_id IN (${placeholders}) AND p.is_deleted = 0 AND p.is_blocked = 0`,
    ...ids
  );
  const posts = all(
    `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
     FROM posts p JOIN users u ON p.user_id = u.id
     WHERE p.user_id IN (${placeholders}) AND p.is_deleted = 0 AND p.is_blocked = 0
     ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    ...ids, limit, offset
  );
  res.json({ posts: enrichPosts(posts, req.userId), total: count.c, page, limit });
});

router.get('/explore', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const count = get('SELECT COUNT(*) as c FROM posts WHERE is_deleted = 0 AND is_blocked = 0');
  const posts = all(
    `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
     FROM posts p JOIN users u ON p.user_id = u.id
     WHERE p.is_deleted = 0 AND p.is_blocked = 0
     ORDER BY (SELECT COUNT(*) FROM likes WHERE post_id = p.id AND type = 'like') DESC
     LIMIT ? OFFSET ?`,
    limit, offset
  );
  res.json({ posts: enrichPosts(posts, req.userId), total: count.c, page, limit });
});

router.post('/:id/like', auth, (req, res) => {
  const type = req.body.type || 'like';
  if (!['like', 'dislike'].includes(type)) {
    return res.status(400).json({ error: 'Тип должен быть like или dislike' });
  }
  const post = get('SELECT id FROM posts WHERE id = ? AND is_deleted = 0', req.params.id);
  if (!post) return res.status(404).json({ error: 'Пост не найден' });

  const existing = get('SELECT * FROM likes WHERE user_id = ? AND post_id = ?', req.userId, req.params.id);
  if (existing) {
    if (existing.type === type) {
      run('DELETE FROM likes WHERE id = ?', existing.id);
      return res.json({ message: 'Реакция удалена', type: null });
    }
    run('UPDATE likes SET type = ? WHERE id = ?', type, existing.id);
    return res.json({ message: 'Реакция изменена', type });
  }

  run('INSERT INTO likes (user_id, post_id, type) VALUES (?, ?, ?)', req.userId, req.params.id, type);
  res.json({ message: 'Реакция добавлена', type });
});

router.post('/:id/save', auth, (req, res) => {
  const existing = get('SELECT id FROM saved_posts WHERE user_id = ? AND post_id = ?', req.userId, req.params.id);
  if (existing) {
    run('DELETE FROM saved_posts WHERE id = ?', existing.id);
    return res.json({ saved: false });
  }
  run('INSERT INTO saved_posts (user_id, post_id) VALUES (?, ?)', req.userId, req.params.id);
  res.json({ saved: true });
});

router.get('/:id', auth, (req, res) => {
  const post = get(
    `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
     FROM posts p JOIN users u ON p.user_id = u.id
     WHERE p.id = ? AND p.is_deleted = 0`,
    req.params.id
  );
  if (!post) return res.status(404).json({ error: 'Пост не найден' });
  res.json(enrichPosts([post], req.userId)[0]);
});

router.get('/saved', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const count = get(
    'SELECT COUNT(*) as c FROM saved_posts sp JOIN posts p ON sp.post_id = p.id WHERE sp.user_id = ? AND p.is_deleted = 0',
    req.userId
  );
  const posts = all(
    `SELECT p.*, u.nickname, u.username, u.avatar as user_avatar, u.is_verified
     FROM saved_posts sp JOIN posts p ON sp.post_id = p.id JOIN users u ON p.user_id = u.id
     WHERE sp.user_id = ? AND p.is_deleted = 0
     ORDER BY sp.created_at DESC LIMIT ? OFFSET ?`,
    req.userId, limit, offset
  );
  res.json({ posts: enrichPosts(posts, req.userId), total: count.c, page, limit });
});

function enrichPosts(posts, userId) {
  return posts.map(p => {
    const likeCount = get('SELECT COUNT(*) as c FROM likes WHERE post_id = ? AND type = ?', p.id, 'like');
    const dislikeCount = get('SELECT COUNT(*) as c FROM likes WHERE post_id = ? AND type = ?', p.id, 'dislike');
    const commentCount = get('SELECT COUNT(*) as c FROM comments WHERE post_id = ? AND is_deleted = 0', p.id);
    const userLike = get('SELECT type FROM likes WHERE post_id = ? AND user_id = ?', p.id, userId);
    const isSaved = get('SELECT id FROM saved_posts WHERE user_id = ? AND post_id = ?', userId, p.id);
    return { ...p, likes_count: likeCount.c, dislikes_count: dislikeCount.c, comments_count: commentCount.c, user_like: userLike?.type || null, is_saved: !!isSaved };
  });
}

module.exports = router;
