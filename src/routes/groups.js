const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');
const { paginate } = require('../utils');

const router = express.Router();

router.get('/', auth, (req, res) => {
  const groups = all(
    `SELECT sg.*,
      (SELECT COUNT(*) FROM group_members WHERE group_id = sg.id) as members_count
     FROM social_groups sg
     JOIN group_members gm ON sg.id = gm.group_id
     WHERE gm.user_id = ?
     ORDER BY sg.created_at DESC`,
    req.userId
  );
  res.json(groups);
});

router.post('/', auth, (req, res) => {
  const { name, description, is_private } = req.body;
  if (!name) return res.status(400).json({ error: 'Название обязательно' });

  const result = run(
    'INSERT INTO social_groups (name, description, creator_id, is_private) VALUES (?, ?, ?, ?)',
    name, description || '', req.userId, is_private ? 1 : 0
  );

  const groupId = result.lastInsertRowid;
  run('INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)', groupId, req.userId, 'creator');

  const group = get(
    `SELECT sg.*, (SELECT COUNT(*) FROM group_members WHERE group_id = sg.id) as members_count
     FROM social_groups sg WHERE sg.id = ?`,
    groupId
  );

  res.status(201).json(group);
});

router.get('/search', auth, (req, res) => {
  const { q } = req.query;
  if (!q) return res.json({ groups: [], total: 0, page: 1, limit: 20 });
  const { page, limit, offset } = paginate(req, 20, 50);
  const count = get(
    'SELECT COUNT(*) as c FROM social_groups WHERE name LIKE ? AND is_private = 0',
    `%${q}%`
  );
  const groups = all(
    `SELECT sg.*,
      (SELECT COUNT(*) FROM group_members WHERE group_id = sg.id) as members_count
     FROM social_groups sg
     WHERE sg.name LIKE ? AND sg.is_private = 0
     ORDER BY members_count DESC LIMIT ? OFFSET ?`,
    `%${q}%`, limit, offset
  );
  res.json({ groups, total: count.c, page, limit });
});

router.get('/:id', auth, (req, res) => {
  const group = get(
    `SELECT sg.*,
      (SELECT COUNT(*) FROM group_members WHERE group_id = sg.id) as members_count
     FROM social_groups sg WHERE sg.id = ?`,
    req.params.id
  );
  if (!group) return res.status(404).json({ error: 'Группа не найдена' });
  res.json(group);
});

router.post('/:id/join', auth, (req, res) => {
  const existing = get('SELECT id FROM group_members WHERE group_id = ? AND user_id = ?', req.params.id, req.userId);
  if (existing) {
    run('DELETE FROM group_members WHERE id = ?', existing.id);
    return res.json({ joined: false });
  }
  run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', req.params.id, req.userId);
  res.json({ joined: true });
});

router.get('/:id/members', auth, (req, res) => {
  const members = all(
    `SELECT u.id, u.nickname, u.username, u.avatar, u.is_verified, gm.role
     FROM group_members gm JOIN users u ON gm.user_id = u.id
     WHERE gm.group_id = ? ORDER BY gm.joined_at ASC`,
    req.params.id
  );
  res.json(members);
});

router.put('/:id', auth, (req, res) => {
  const { name, description, avatar, is_private } = req.body;
  const group = get('SELECT * FROM social_groups WHERE id = ?', req.params.id);
  if (!group) return res.status(404).json({ error: 'Группа не найдена' });

  const member = get('SELECT * FROM group_members WHERE group_id = ? AND user_id = ? AND role IN (?, ?)', req.params.id, req.userId, 'creator', 'admin');
  if (!member) return res.status(403).json({ error: 'Нет прав' });

  const updates = [];
  const params = [];
  if (name !== undefined) { updates.push('name = ?'); params.push(name); }
  if (description !== undefined) { updates.push('description = ?'); params.push(description); }
  if (avatar !== undefined) { updates.push('avatar = ?'); params.push(avatar); }
  if (is_private !== undefined) { updates.push('is_private = ?'); params.push(is_private ? 1 : 0); }
  if (updates.length === 0) return res.status(400).json({ error: 'Нет данных' });

  params.push(req.params.id);
  run(`UPDATE social_groups SET ${updates.join(', ')} WHERE id = ?`, ...params);
  res.json({ message: 'Группа обновлена' });
});

module.exports = router;
