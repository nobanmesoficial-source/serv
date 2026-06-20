const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');
const { paginate } = require('../utils');

const router = express.Router();

router.get('/:chatId', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 50, 200);
  const count = get('SELECT COUNT(*) as c FROM messages WHERE chat_id = ?', req.params.chatId);
  const messages = all(
    `SELECT m.*, u.nickname, u.username, u.avatar, u.is_verified
     FROM messages m JOIN users u ON m.sender_id = u.id
     WHERE m.chat_id = ?
     ORDER BY m.created_at DESC LIMIT ? OFFSET ?`,
    req.params.chatId, limit, offset
  );

  run('UPDATE messages SET is_read = 1 WHERE chat_id = ? AND sender_id != ? AND is_read = 0',
    req.params.chatId, req.userId);

  res.json({ messages: messages.reverse(), total: count.c, page, limit });
});

router.post('/:chatId', auth, (req, res) => {
  req.upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const content = req.body.content || '';
    let image_url = req.body.image_url || '';
    const reply_to_id = req.body.reply_to_id || null;
    if (req.file) image_url = `/uploads/${req.file.filename}`;
    if (!content && !image_url) return res.status(400).json({ error: 'Пустое сообщение' });

    const result = run(
      'INSERT INTO messages (chat_id, sender_id, content, image_url, reply_to_id) VALUES (?, ?, ?, ?, ?)',
      req.params.chatId, req.userId, content, image_url, reply_to_id
    );

    const message = get(
      `SELECT m.*, u.nickname, u.username, u.avatar, u.is_verified
       FROM messages m JOIN users u ON m.sender_id = u.id WHERE m.id = ?`,
      result.lastInsertRowid
    );

    if (req.io) {
      req.io.to(`chat:${req.params.chatId}`).emit('message', message);
    }

    res.status(201).json(message);
  });
});

router.delete('/:id', auth, (req, res) => {
  const msg = get('SELECT * FROM messages WHERE id = ?', req.params.id);
  if (!msg) return res.status(404).json({ error: 'Сообщение не найдено' });
  if (msg.sender_id !== req.userId) return res.status(403).json({ error: 'Нет прав' });
  run('DELETE FROM messages WHERE id = ?', req.params.id);
  res.json({ message: 'Сообщение удалено' });
});

module.exports = router;
