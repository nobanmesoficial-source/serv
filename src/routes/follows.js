const express = require('express');
const { all, get, run, exec } = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

router.post('/:userId', auth, (req, res) => {
  const targetId = parseInt(req.params.userId);
  if (targetId === req.userId) return res.status(400).json({ error: 'Нельзя подписаться на себя' });

  const existing = get('SELECT id FROM follows WHERE follower_id = ? AND following_id = ?', req.userId, targetId);
  if (existing) {
    run('DELETE FROM follows WHERE id = ?', existing.id);
    return res.json({ following: false });
  }
  run('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)', req.userId, targetId);
  res.json({ following: true });
});

router.get('/:userId/status', auth, (req, res) => {
  const isFollowing = get('SELECT id FROM follows WHERE follower_id = ? AND following_id = ?', req.userId, req.params.userId);
  const isFollower = get('SELECT id FROM follows WHERE follower_id = ? AND following_id = ?', req.params.userId, req.userId);
  res.json({ is_following: !!isFollowing, is_follower: !!isFollower });
});

module.exports = router;
