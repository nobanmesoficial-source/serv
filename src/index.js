const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const fs = require('fs');
const multer = require('multer');
const { Server } = require('socket.io');
const { initDb } = require('./db');
const { migrate } = require('./migrate');
const { rateLimit } = require('./rateLimit');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST'] } });

const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /\.(jpg|jpeg|png|gif|webp|mp4|mov|avi)$/i;
    if (allowed.test(path.extname(file.originalname))) return cb(null, true);
    cb(new Error('Недопустимый формат файла'), false);
  }
});

app.use((req, res, next) => { req.upload = upload; req.io = io; next(); });

async function start() {
  await initDb();
  migrate();

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(uploadsDir));

app.use('/api', rateLimit({ windowMs: 60000, max: 200 }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/posts', require('./routes/posts'));
app.use('/api/comments', require('./routes/comments'));
app.use('/api/follows', require('./routes/follows'));
app.use('/api/chats', require('./routes/chats'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/calls', require('./routes/calls'));
app.use('/api/groups', require('./routes/groups'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.use((err, req, res, next) => {
  console.error('[ERROR]', err.stack || err.message || err);
  res.status(500).json({ error: err.message || 'Внутренняя ошибка сервера' });
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('join-chat', (chatId) => {
    socket.join(`chat:${chatId}`);
  });

  socket.on('leave-chat', (chatId) => {
    socket.leave(`chat:${chatId}`);
  });

  socket.on('new-message', (data) => {
    io.to(`chat:${data.chat_id}`).emit('message', data);
  });

  socket.on('typing', (data) => {
    socket.to(`chat:${data.chat_id}`).emit('typing', { user_id: data.user_id, username: data.username });
  });

  socket.on('call-start', (data) => {
    io.to(`user:${data.callee_id}`).emit('incoming-call', data);
  });

  socket.on('call-end', (data) => {
    io.to(`chat:${data.chat_id}`).emit('call-ended', data);
  });

  socket.on('call-accept', (data) => {
    io.to(`user:${data.callee_id}`).emit('call-accepted', data);
  });

  socket.on('call-reject', (data) => {
    io.to(`user:${data.caller_id}`).emit('call-rejected', data);
  });

  socket.on('webrtc-offer', (data) => {
    io.to(`user:${data.targetId}`).emit('webrtc-offer', { sdp: data.sdp, callerId: data.callerId });
  });

  socket.on('webrtc-answer', (data) => {
    io.to(`user:${data.targetId}`).emit('webrtc-answer', { sdp: data.sdp, calleeId: data.calleeId });
  });

  socket.on('webrtc-ice', (data) => {
    io.to(`user:${data.targetId}`).emit('webrtc-ice', { candidate: data.candidate, from: data.from });
  });

  socket.on('register', (userId) => {
    socket.join(`user:${userId}`);
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });
});

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`\n  #МыВместе Server running on http://localhost:${PORT}`);
    console.log(`  API: http://localhost:${PORT}/api`);
    console.log(`  WebSocket: ws://localhost:${PORT}\n`);
  });
}

start().catch(e => {
  console.error('Failed to start:', e);
  process.exit(1);
});
