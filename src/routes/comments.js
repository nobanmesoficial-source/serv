const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

router.get('/post/:postId', auth, (req, res) => {
  const comments = all(
    `SELECT c.*, u.nickname, u.username, u.avatar, u.is_verified
     FROM comments c JOIN users u ON c.user_id = u.id
     WHERE c.post_id = ? AND c.is_deleted = 0 AND c.is_blocked = 0
     ORDER BY c.created_at ASC`,
    req.params.postId
  );

  const enriched = comments.map(c => {
    const likeCount = get('SELECT COUNT(*) as c FROM likes WHERE comment_id = ? AND type = ?', c.id, 'like');
    const dislikeCount = get('SELECT COUNT(*) as c FROM likes WHERE comment_id = ? AND type = ?', c.id, 'dislike');
    const userLike = get('SELECT type FROM likes WHERE comment_id = ? AND user_id = ?', c.id, req.userId);
    return { ...c, likes_count: likeCount.c, dislikes_count: dislikeCount.c, user_like: userLike?.type || null };
  });

  res.json(enriched);
});

router.post('/post/:postId', auth, (req, res) => {
  const { content } = req.body;
  if (!content) return res.status(400).json({ error: 'Напишите комментарий' });
  const result = run('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)', req.params.postId, req.userId, content);
  const comment = get(
    `SELECT c.*, u.nickname, u.username, u.avatar, u.is_verified
     FROM comments c JOIN users u ON c.user_id = u.id WHERE c.id = ?`,
    result.lastInsertRowid
  );
  res.status(201).json(comment);
});

router.delete('/:id', auth, (req, res) => {
  const comment = get('SELECT * FROM comments WHERE id = ?', req.params.id);
  if (!comment) return res.status(404).json({ error: 'Комментарий не найден' });
  if (comment.user_id !== req.userId) return res.status(403).json({ error: 'Нет прав' });
  run('UPDATE comments SET is_deleted = 1 WHERE id = ?', req.params.id);
  res.json({ message: 'Комментарий удалён' });
});

router.post('/:id/like', auth, (req, res) => {
  const { type } = req.body;
  if (!type || !['like', 'dislike'].includes(type)) {
    return res.status(400).json({ error: 'Тип должен быть like или dislike' });
  }
  const existing = get('SELECT * FROM likes WHERE user_id = ? AND comment_id = ?', req.userId, req.params.id);
  if (existing) {
    if (existing.type === type) {
      run('DELETE FROM likes WHERE id = ?', existing.id);
      return res.json({ message: 'Реакция удалена', type: null });
    }
    run('UPDATE likes SET type = ? WHERE id = ?', type, existing.id);
    return res.json({ message: 'Реакция изменена', type });
  }
  run('INSERT INTO likes (user_id, comment_id, type) VALUES (?, ?, ?)', req.userId, req.params.id, type);
  res.json({ message: 'Реакция добавлена', type });
});

module.exports = router;
