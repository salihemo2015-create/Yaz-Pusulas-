import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { formatTurkishDateTime } from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { checkSystemHealth, requireSupabaseAdmin, SupabaseUnavailableError } from '../services/supabaseClient';
import {
  getGeminiModelConfig,
  isAiDataProcessingApproved,
  isGeminiConfigured,
} from '../ai/geminiService';

const router = Router();

router.get('/schema-sql', (_req, res) => {
  try {
    const sqlPath = path.resolve(process.cwd(), 'supabase/migrations/001_initial_schema.sql');
    const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf-8') : '';
    res.json({ sql });
  } catch {
    res.status(500).json({ error: 'Kurulum SQL dosyası okunamadı.' });
  }
});

router.get('/status', async (_req, res) => {
  const health = await checkSystemHealth();
  const geminiConfigured = isGeminiConfigured();
  const modelConfig = getGeminiModelConfig();
  const aiDataProcessingApproved = isAiDataProcessingApproved();
  const bootstrapSecretConfigured = Boolean(process.env.TEACHER_BOOTSTRAP_SECRET?.trim());
  const initialTeacherEmailConfigured = Boolean(process.env.INITIAL_TEACHER_EMAIL?.trim());
  const nowIso = new Date().toISOString();

  const missingEnvVars: string[] = [];
  if (!process.env.SUPABASE_URL?.trim()) missingEnvVars.push('SUPABASE_URL');
  if (!process.env.SUPABASE_ANON_KEY?.trim()) missingEnvVars.push('SUPABASE_ANON_KEY');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!bootstrapSecretConfigured) missingEnvVars.push('TEACHER_BOOTSTRAP_SECRET');
  if (!initialTeacherEmailConfigured) missingEnvVars.push('INITIAL_TEACHER_EMAIL');
  if (!geminiConfigured) missingEnvVars.push('GEMINI_API_KEY');
  if (!process.env.GEMINI_MODEL?.trim()) missingEnvVars.push('GEMINI_MODEL');
  if (!aiDataProcessingApproved) missingEnvVars.push('AI_DATA_PROCESSING_APPROVED');

  const supabaseReady = health.configured && health.postgresOk;

  res.json({
    dataSource: supabaseReady ? 'supabase' : 'unconfigured',
    dataSourceLabel: supabaseReady ? 'Supabase PostgreSQL' : 'Supabase Bağlantısı Yok (Yapılandırılmadı)',
    supabaseConfigured: health.configured,
    supabaseAuthOk: health.supabaseAuthOk,
    supabaseAuthDetail: health.supabaseAuthDetail,
    postgresOk: health.postgresOk,
    postgresDetail: health.postgresDetail,
    supabaseStorageOk: health.supabaseStorageOk,
    supabaseStorageDetail: health.supabaseStorageDetail,
    geminiConfigured,
    geminiModel: modelConfig.modelId,
    geminiModelValid: modelConfig.valid,
    geminiModelError: modelConfig.error,
    aiDataProcessingApproved,
    teacherBootstrapped: health.teacherBootstrapped,
    bootstrapSecretConfigured,
    initialTeacherEmailConfigured,
    registeredUserCount: health.registeredUserCount,
    queueStatus: health.queueStatus,
    missingEnvVars,
    serverTimeUtc: nowIso,
    serverTimeIstanbul: formatTurkishDateTime(nowIso),
  });
});

router.get('/activity-logs', requireAuth, requireRole('teacher', 'admin'), async (_req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: rows, error } = await admin
      .from('activity_logs')
      .select('id, actor_id, action, entity_type, entity_id, metadata, created_at, profiles(full_name)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      logs: (rows ?? []).map((r) => {
        const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        return {
          id: String(r.id),
          actorName: prof?.full_name ? String(prof.full_name) : 'Sistem',
          action: String(r.action),
          entityType: String(r.entity_type),
          entityId: String(r.entity_id),
          metadata: r.metadata ?? {},
          createdAt: String(r.created_at),
        };
      }),
    });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Denetim kayıtları yüklenemedi.' });
  }
});

export default router;
