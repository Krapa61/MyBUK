import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createMyBukRouter } from './src/server/routes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api', createMyBukRouter());

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use(
  '/api',
  (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const rawStatus =
      typeof err?.status === 'number'
        ? err.status
        : typeof err?.statusCode === 'number'
        ? err.statusCode
        : 500;
    const status =
      rawStatus === 403
        ? 400
        : rawStatus === 502 || rawStatus === 503 || rawStatus === 504
        ? 500
        : rawStatus >= 400 && rawStatus < 600
        ? rawStatus
        : 500;
    const message =
      status === 413
        ? 'Attached document payload is too large for the AI server.'
        : err?.message || 'Unexpected AI server error.';
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  }
);

const PORT = Number(process.env.PORT) || 3000;
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`MyBUK server listening on port ${PORT}`);
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection in MyBUK server:', reason);
  });
});
server.requestTimeout = 300000;
server.headersTimeout = 65000;
server.keepAliveTimeout = 60000;

const distDir = path.join(__dirname, 'dist');
const distIndex = path.join(distDir, 'index.html');
const isDev = process.env.NODE_ENV !== 'production';

if (isDev) {
  try {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } catch (e) {
    console.warn('Vite middleware initialization warning:', e);
  }
} else if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    if (fs.existsSync(distIndex)) {
      res.sendFile(distIndex);
    } else {
      res.status(404).send('Built assets missing');
    }
  });
}
