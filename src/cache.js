const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) { cache.delete(key); return null; }
  return entry.value;
}

function setCache(key, value, ttlSeconds = 60) {
  cache.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
}

function clearCache(pattern) {
  if (!pattern) { cache.clear(); return; }
  for (const key of cache.keys()) {
    if (key.includes(pattern)) cache.delete(key);
  }
}

module.exports = { getCached, setCache, clearCache };
