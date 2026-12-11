// Mihmas Coffee – Express server: website, public API, admin API and admin panel.
require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { UPLOAD_DIR } = require('./db');
const { seedIfEmpty } = require('../scripts/seed');

const isProd = process.env.NODE_ENV === 'production';
if (!process.env.ADMIN_PASSWORD) {
  console.warn('\n⚠  ADMIN_PASSWORD is not set. Copy .env.example to .env and set a password to use /admin.\n');
}
if (isProd && (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12 || process.env.ADMIN_PASSWORD === 'change-me-please-123')) {
  console.error('Refusing to start in production: set a strong ADMIN_PASSWORD (12+ characters) in .env');
  process.exit(1);
}

seedIfEmpty(); // first run: load the sample menu

const app = express();
app.set('trust proxy', 1); // correct client IPs behind Nginx/Render/Railway

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", "'unsafe-inline'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:'],
      'connect-src': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
      'upgrade-insecure-requests': isProd ? [] : null
    }
  }
}));
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());

// API
app.use('/api', require('./routes/public'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Uploaded photos and static files
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', fallthrough: false }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: isProd ? '1h' : 0 }));

// Errors
app.use((err, req, res, next) => {
  if (err && err.status === 404) return res.status(404).send('Not found');
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'The photo must be under 6 MB' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n☕ Mihmas Coffee running`);
    console.log(`   Website: http://localhost:${PORT}`);
    console.log(`   Admin:   http://localhost:${PORT}/admin\n`);
  });
}

module.exports = app;
