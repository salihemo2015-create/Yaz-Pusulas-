import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';

import { csrfProtection } from './server/middleware/auth';
import { createRateLimiter } from './server/middleware/rateLimit';
import { isSupabaseConfigured } from './server/services/supabaseClient';
import { startDeadlineScheduler } from './server/jobs/evaluationQueue';

import authRoutes from './server/routes/auth';
import classRoutes from './server/routes/classes';
import assignmentRoutes from './server/routes/assignments';
import submissionRoutes, { filesRouter } from './server/routes/submissions';
import evaluationRoutes from './server/routes/evaluations';
import reportRoutes from './server/routes/reports';
import notificationRoutes from './server/routes/notifications';
import systemRoutes from './server/routes/system';
import demoRoutes from './server/routes/demo';

async function startServer() {
  if (!isSupabaseConfigured()) {
    console.warn(
      '[YazıPusulası] Uyarı: SUPABASE_URL, SUPABASE_ANON_KEY veya SUPABASE_SERVICE_ROLE_KEY eksik. Veritabanı ve kimlik doğrulama işlemleri Supabase yapılandırılana kadar 503 döndürecektir.'
    );
  }
  startDeadlineScheduler();

  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '12mb' }));

  const generalLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 240 });
  const authLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Çok fazla kimlik doğrulama denemesi yapıldı. Lütfen bir dakika bekleyin.',
  });
  const aiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    message: 'Yapay zekâ istek limiti aşıldı. Lütfen kısa bir süre sonra tekrar deneyin.',
  });

  app.use('/api', generalLimiter);
  app.use('/api', csrfProtection);

  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/assignments', assignmentRoutes);
  app.use('/api/submissions', submissionRoutes);
  app.use('/api/files', filesRouter);
  app.use('/api/evaluations', aiLimiter, evaluationRoutes);
  app.use('/api/demo', aiLimiter, demoRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/system', systemRoutes);

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'yazipusulasi',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API uç noktası bulunamadı.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`YazıPusulası sunucusu http://localhost:${PORT} adresinde çalışıyor.`);
  });
}

startServer().catch((err) => {
  console.error('Sunucu başlatılamadı:', err);
  process.exit(1);
});
