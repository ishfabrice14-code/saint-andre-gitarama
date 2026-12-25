const cookie = require('cookie');
const { Server } = require('socket.io');

let io = null;

function initSocket(httpServer, sessionMiddleware) {
  io = new Server(httpServer, { cors: { origin: true, credentials: true } });
  const cookieName = 'sag.sid';

  io.use((socket, next) => {
    const raw = cookie.parse(socket.handshake.headers.cookie || '')[cookieName];
    if (!raw || !raw.startsWith('s:')) return next(new Error('Unauthorized'));

    // Let express-session verify the signed cookie, load the session from its
    // store and attach it to socket.request.session. The session middleware
    // function itself has no .store property, and session objects have no .get().
    sessionMiddleware(socket.request, {}, (err) => {
      if (err) return next(err);
      const session = socket.request.session;
      if (!session || !session.user) return next(new Error('Unauthorized'));
      socket.data.user = session.user;
      next();
    });
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);
    socket.join(`role:${user.role}`);
    socket.emit('notification:connected', { user: user.id, role: user.role });

    socket.on('notification:mark-read', async (notificationId) => {
      try {
        const { query } = require('./database');
        await query(
          'UPDATE notifications SET read_at = NOW() WHERE id = ? AND user_id = ? AND read_at IS NULL',
          [notificationId, user.id]
        );
        socket.emit('notification:read', notificationId);
      } catch (e) { /* ignore */ }
    });
  });

  return io;
}

function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}

function emitToRole(role, event, payload) {
  if (io) io.to(`role:${role}`).emit(event, payload);
}

function getIO() { return io; }

module.exports = { initSocket, emitToUser, emitToRole, getIO };
