const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');
const { paginate } = require('../utils');

const router = express.Router();

router.post('/start', auth, (req, res) => {
  const { chat_id, callee_id, type } = req.body;
  if (!chat_id || !callee_id || !type) {
    return res.status(400).json({ error: 'Укажите chat_id, callee_id и type' });
  }
  const result = run(
    'INSERT INTO calls (chat_id, caller_id, callee_id, type) VALUES (?, ?, ?, ?)',
    chat_id, req.userId, callee_id, type
  );
  res.status(201).json({ id: result.lastInsertRowid, status: 'started' });
});

router.put('/:id/end', auth, (req, res) => {
  const { duration } = req.body;
  run(
    "UPDATE calls SET status = 'ended', duration = ?, ended_at = datetime('now') WHERE id = ?",
    duration || 0, req.params.id
  );
  res.json({ message: 'Звонок завершён' });
});

router.put('/:id/reject', auth, (req, res) => {
  run(
    "UPDATE calls SET status = 'rejected', ended_at = datetime('now') WHERE id = ?",
    req.params.id
  );
  res.json({ message: 'Звонок отклонён' });
});

router.get('/history', auth, (req, res) => {
  const { page, limit, offset } = paginate(req, 20, 100);
  const count = get(
    'SELECT COUNT(*) as c FROM calls WHERE caller_id = ? OR callee_id = ?',
    req.userId, req.userId
  );
  const calls = all(
    `SELECT c.*, u.nickname, u.username, u.avatar
     FROM calls c JOIN users u ON u.id = CASE WHEN c.caller_id = ? THEN c.callee_id ELSE c.caller_id END
     WHERE c.caller_id = ? OR c.callee_id = ?
     ORDER BY c.started_at DESC LIMIT ? OFFSET ?`,
    req.userId, req.userId, req.userId, limit, offset
  );
  res.json({ calls, total: count.c, page, limit });
});

module.exports = router;
