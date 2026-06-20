const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

router.get('/', auth, (req, res) => {
  const chats = all(
    `SELECT c.*,
      (SELECT content FROM messages WHERE chat_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
      (SELECT created_at FROM messages WHERE chat_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time,
      (SELECT COUNT(*) FROM messages WHERE chat_id = c.id AND sender_id != ? AND is_read = 0) as unread_count
     FROM chats c
     JOIN chat_members cm ON c.id = cm.chat_id
     WHERE cm.user_id = ?
     ORDER BY last_message_time DESC`,
    req.userId, req.userId
  );

  const enriched = chats.map(chat => {
    const members = all(
      `SELECT u.id, u.nickname, u.username, u.avatar, u.is_verified
       FROM chat_members cm JOIN users u ON cm.user_id = u.id WHERE cm.chat_id = ?`,
      chat.id
    );

    let chatName = chat.name;
    let chatAvatar = chat.avatar;
    if (chat.type === 'private') {
      const other = members.find(m => m.id !== req.userId);
      if (other) {
        chatName = other.nickname;
        chatAvatar = other.avatar;
      }
    }

    return { ...chat, name: chatName, avatar: chatAvatar, members };
  });

  res.json(enriched);
});

router.post('/', auth, (req, res) => {
  const { type, name, member_ids } = req.body;
  if (!type) return res.status(400).json({ error: 'Укажите тип чата' });

  if (type === 'private') {
    const otherId = member_ids?.[0];
    if (!otherId) return res.status(400).json({ error: 'Укажите участника' });

    const existing = get(
      `SELECT c.id FROM chats c
       JOIN chat_members cm1 ON c.id = cm1.chat_id AND cm1.user_id = ?
       JOIN chat_members cm2 ON c.id = cm2.chat_id AND cm2.user_id = ?
       WHERE c.type = 'private'`,
      req.userId, otherId
    );

    if (existing) return res.json({ id: existing.id, existing: true });
  }

  const result = run('INSERT INTO chats (type, name) VALUES (?, ?)', type, name || '');
  const chatId = result.lastInsertRowid;

  run('INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?)', chatId, req.userId);
  if (member_ids) {
    member_ids.forEach(id => run('INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?)', chatId, id));
  }

  res.status(201).json({ id: chatId, existing: false });
});

router.get('/:id/members', auth, (req, res) => {
  const members = all(
    `SELECT u.id, u.nickname, u.username, u.avatar, u.is_verified
     FROM chat_members cm JOIN users u ON cm.user_id = u.id WHERE cm.chat_id = ?`,
    req.params.id
  );
  res.json(members);
});

router.post('/:id/add', auth, (req, res) => {
  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ error: 'Укажите user_id' });
  run('INSERT OR IGNORE INTO chat_members (chat_id, user_id) VALUES (?, ?)', req.params.id, user_id);
  res.json({ message: 'Участник добавлен' });
});

module.exports = router;
