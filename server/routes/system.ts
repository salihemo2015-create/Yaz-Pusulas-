import { Router } from 'express';
import { formatTurkishDateTime } from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { getDb, isTeacherBootstrapped } from '../services/db';
import { checkSupabaseHealth } from '../services/supabaseClient';
import {
  getConfiguredGeminiModel,
  isAiDataProcessingApproved,
  isGeminiConfigured,
} from '../ai/geminiService';

const router = Router();

router.get('/status', async (_req, res) => {
  const supabase = await checkSupabaseHealth();
  const geminiConfigured = isGeminiConfigured();
  const aiDataProcessingApproved = isAiDataProcessingApproved();
  const teacherBootstrapped = isTeacherBootstrapped();
  const nowIso = new Date().toISOString();

  const missingEnvVars: string[] = [];
  if (!process.env.SUPABASE_URL?.trim()) missingEnvVars.push('SUPABASE_URL');
  if (!process.env.SUPABASE_ANON_KEY?.trim()) missingEnvVars.push('SUPABASE_ANON_KEY');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!geminiConfigured) missingEnvVars.push('GEMINI_API_KEY');
  if (!aiDataProcessingApproved) missingEnvVars.push('AI_DATA_PROCESSING_APPROVED');

  res.json({
    mode: supabase.configured && supabase.reachable ? 'supabase' : 'local_sqlite',
    supabaseConfigured: supabase.configured,
    supabaseReachable: supabase.reachable,
    geminiConfigured,
    geminiModel: getConfiguredGeminiModel(),
    aiDataProcessingApproved,
    teacherBootstrapped,
    demoModeAvailable: true,
    missingEnvVars,
    serverTimeUtc: nowIso,
    serverTimeIstanbul: formatTurkishDateTime(nowIso),
  });
});

router.get('/activity-logs', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT al.*, p.full_name as actor_name
       FROM activity_logs al
       LEFT JOIN profiles p ON p.id = al.actor_id
       ORDER BY al.created_at DESC
       LIMIT 100`
    )
    .all() as Array<Record<string, unknown>>;

  res.json({
    logs: rows.map((r) => ({
      id: String(r.id),
      actorName: r.actor_name ? String(r.actor_name) : 'Sistem',
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      metadata: JSON.parse(String(r.metadata || '{}')),
      createdAt: String(r.created_at),
    })),
  });
});

export default router;
