const requests = new Map();

function rateLimit({ windowMs = 60000, max = 100 } = {}) {
  return (req, res, next) => {
    const key = req.ip || req.connection.remoteAddress || 'unknown';
    const now = Date.now();
    if (!requests.has(key)) {
      requests.set(key, []);
    }
    const timestamps = requests.get(key).filter(t => now - t < windowMs);
    timestamps.push(now);
    requests.set(key, timestamps);
    if (timestamps.length > max) {
      return res.status(429).json({ error: 'Слишком много запросов. Попробуйте позже.' });
    }
    next();
  };
}

function clearOld() {
  const now = Date.now();
  for (const [key, timestamps] of requests) {
    const filtered = timestamps.filter(t => now - t < 60000);
    if (filtered.length === 0) requests.delete(key);
    else requests.set(key, filtered);
  }
}
setInterval(clearOld, 60000);

module.exports = { rateLimit };
