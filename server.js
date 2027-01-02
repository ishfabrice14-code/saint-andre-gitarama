require('dotenv').config();
const http = require('http');
const path = require('path');
const express = require('express');
const session = require('express-session');
const { testConnection } = require('./config/database');
const { setViewLocals } = require('./middleware/auth');
const { csrfProtect } = require('./middleware/csrf');
const { generalLimiter, authLimiter, apiLimiter } = require('./middleware/rateLimit');
const { auditLogger } = require('./middleware/audit');
const { initSocket } = require('./config/socket');
const sessionHolder = require('./config/sessionHolder');
const routes = require('./routes');
const momoController = require('./controllers/momoController');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  next();
});

app.use(generalLimiter);

// View engine & static assets
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Body parsers
// Flat querystring parsing keeps literal bracket keys such as status[12] intact
// (qs with extended:true coerces numeric bracket keys into array indices).
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use(express.json({ limit: '2mb' }));

// Session
const sessionMiddleware = session({
  name: 'sag.sid',
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 8,
  },
});
app.use(sessionMiddleware);
app.use((req, res, next) => sessionHolder.run(() => {
  sessionHolder.setUserId(req.session?.user?.id || null);
  next();
}));
app.use(csrfProtect);
app.use(auditLogger);
app.use(setViewLocals);
app.use('/api', apiLimiter);

// MTN MoMo Collections callback (server-to-server from MTN; no session or CSRF)
app.post('/api/momo/callback', momoController.callback);

// Routes
app.use('/', routes);

// 404
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'Endpoint not found.' });
  }
  return res.status(404).render('error', {
    title: 'Page Not Found',
    code: 404,
    message: 'The page you requested does not exist.',
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[ERROR]', err);
  const status = err.status || 500;
  const message = status === 500 && process.env.NODE_ENV === 'production'
    ? 'An unexpected error occurred.'
    : err.message;
  if (req.path.startsWith('/api/')) {
    return res.status(status).json({ success: false, message });
  }
  return res.status(status).render('error', {
    title: 'Error',
    code: status,
    message,
  });
});

const httpServer = http.createServer(app);
initSocket(httpServer, sessionMiddleware);

async function start() {
  try {
    const info = await testConnection();
    console.log(`MySQL connected: ${info.db} (MySQL ${info.version})`);
    httpServer.listen(PORT, () => {
      console.log(`SAINT ANDRÉ GITARAMA SMS running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to connect to MySQL:', err.message);
    console.error('Please check DB credentials in .env and run: npm run db:init');
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = { app, httpServer, start };
