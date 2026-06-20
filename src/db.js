const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'data', 'myvmeste.db');
let db = null;

function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDb() first.');
  return db;
}

async function initDb() {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const SQL = await initSqlJs();

  if (fs.existsSync(dbPath)) {
    const buffer = fs.readFileSync(dbPath);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON');
  return db;
}

function saveDb() {
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(dbPath, Buffer.from(data));
}

function prepare(sql) {
  return db.prepare(sql);
}

function all(sql, ...params) {
  try {
    const stmt = prepare(sql);
    stmt.bind(params);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.reset();
    return results;
  } catch (e) {
    console.error('[DB] all error:', e.message, 'SQL:', sql, 'Params:', params);
    throw e;
  }
}

function get(sql, ...params) {
  try {
    const stmt = prepare(sql);
    stmt.bind(params);
    let result = null;
    if (stmt.step()) {
      result = stmt.getAsObject();
    }
    stmt.reset();
    return result;
  } catch (e) {
    console.error('[DB] get error:', e.message, 'SQL:', sql, 'Params:', params);
    throw e;
  }
}

function run(sql, ...params) {
  try {
    const stmt = prepare(sql);
    stmt.bind(params);
    stmt.step();
    stmt.reset();
    const lastId = db.exec("SELECT last_insert_rowid() as id");
    saveDb();
    return {
      lastInsertRowid: lastId?.[0]?.values?.[0]?.[0] || 0,
      changes: db.getRowsModified()
    };
  } catch (e) {
    console.error('[DB] run error:', e.message, 'SQL:', sql, 'Params:', params);
    throw e;
  }
}

function exec(sql) {
  try {
    db.run(sql);
    saveDb();
  } catch (e) {
    console.error('[DB] exec error:', e.message, 'SQL:', sql);
    throw e;
  }
}

module.exports = { getDb, initDb, saveDb, dbPath, all, get, run, exec };
