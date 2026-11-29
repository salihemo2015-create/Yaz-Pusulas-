import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { formatTurkishDateTime } from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import {
  checkSystemHealth,
  isSupabaseConfigured,
  isTeacherBootstrapped,
  requireSupabaseAdmin,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import {
  getGeminiModelConfig,
  isAiDataProcessingApproved,
  isGeminiConfigured,
} from '../ai/geminiService';

const router = Router();

/**
 * Public minimal bootstrap check (zero sensitive internals, zero user counts, zero missingEnvVars).
 */
router.get('/bootstrap-status', async (_req, res) => {
  const supabaseConfigured = isSupabaseConfigured();
  const teacherBootstrapped = supabaseConfigured ? await isTeacherBootstrapped() : false;
  res.json({
    dataSource: supabaseConfigured ? 'supabase' : 'unconfigured',
    supabaseConfigured,
    teacherBootstrapped,
    bootstrapSecretConfigured: Boolean(process.env.TEACHER_BOOTSTRAP_SECRET?.trim()),
    initialTeacherEmailConfigured: Boolean(process.env.INITIAL_TEACHER_EMAIL?.trim()),
  });
});

router.get('/schema-sql', requireAuth, requireRole('teacher', 'admin'), (_req: AuthenticatedRequest, res) => {
  try {
    const files = [
      'supabase/migrations/001_initial_schema.sql',
      'supabase/migrations/003_student_number_and_helpers.sql',
      'supabase/migrations/004_security_push_prefs_6abc.sql',
    ];
    const parts = files
      .map((rel) => {
        const full = path.resolve(process.cwd(), rel);
        return fs.existsSync(full) ? fs.readFileSync(full, 'utf-8') : '';
      })
      .filter(Boolean);
    res.json({ sql: parts.join('\n\n-- ==========================================================\n\n') });
  } catch {
    res.status(500).json({ error: 'Kurulum SQL dosyası okunamadı.' });
  }
});

router.get('/status', requireAuth, requireRole('teacher', 'admin'), async (_req: AuthenticatedRequest, res) => {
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

const SECURITY_ACTIONS = new Set([
  'failed_login_attempt',
  'unauthorized_ai_access_attempt',
  'unauthorized_role_access_attempt',
  'cross_class_login_attempt',
  'cross_class_access_attempt',
  'locked_submission_tamper_attempt',
  'invalid_join_code_attempt',
  'unauthorized_file_access_attempt',
  'student_suspended',
  'student_reactivated',
  'assignment_emergency_locked',
  'assignment_emergency_unlocked',
  'evaluation_withdrawn',
  'submission_reopened',
  'class_registrations_toggled',
  'class_join_code_rotated',
  'class_join_code_toggled',
]);

router.get('/activity-logs', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';

    let query = admin
      .from('activity_logs')
      .select('id, actor_id, action, entity_type, entity_id, metadata, created_at, profiles(full_name)')
      .order('created_at', { ascending: false })
      .limit(150);

    if (actionFilter) {
      query = query.eq('action', actionFilter);
    } else if (category === 'security') {
      query = query.in('action', Array.from(SECURITY_ACTIONS));
    }

    const { data: rows, error } = await query;

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      logs: (rows ?? []).map((r) => {
        const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        return {
          id: String(r.id),
          actorId: r.actor_id ? String(r.actor_id) : null,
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
