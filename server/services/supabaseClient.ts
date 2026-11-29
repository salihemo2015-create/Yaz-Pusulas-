import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { EvaluationJobStatus } from '../../src/shared/types';
import { ALLOWED_CLASS_NAMES, FIXED_GRADE_LEVEL, normalizeFixedClassName } from '../../src/shared/validation';
import { sendSanitizedWebPushToUser, type PushCategory } from './pushService';

let cachedAdmin: SupabaseClient | null = null;
let cachedAnon: SupabaseClient | null = null;
let cachedSignature = '';

export class SupabaseUnavailableError extends Error {
  statusCode = 503;

  constructor(
    message = 'Supabase veritabanı bağlantısı yapılandırılmamış veya erişilemiyor. Lütfen SUPABASE_URL, SUPABASE_ANON_KEY ve SUPABASE_SERVICE_ROLE_KEY ayarlarını kontrol edin.'
  ) {
    super(message);
    this.name = 'SupabaseUnavailableError';
  }
}

function getEnvSignature(): string {
  return [
    process.env.SUPABASE_URL?.trim() || '',
    process.env.SUPABASE_ANON_KEY?.trim() || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
  ].join('|');
}

export function resetSupabaseClientCache(): void {
  cachedAdmin = null;
  cachedAnon = null;
  cachedSignature = '';
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  const sig = getEnvSignature();
  if (!cachedAdmin || cachedSignature !== sig) {
    cachedSignature = sig;
    cachedAdmin = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
  }
  return cachedAdmin;
}

export function requireSupabaseAdmin(): SupabaseClient {
  const client = getSupabaseAdmin();
  if (!client) {
    throw new SupabaseUnavailableError();
  }
  return client;
}

export function getSupabaseAnon(): SupabaseClient | null {
  if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_ANON_KEY?.trim()) return null;
  const sig = getEnvSignature();
  if (!cachedAnon || cachedSignature !== sig) {
    cachedSignature = sig;
    cachedAnon = createClient(
      process.env.SUPABASE_URL.trim(),
      process.env.SUPABASE_ANON_KEY.trim(),
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
  }
  return cachedAnon;
}

export function requireSupabaseAnon(): SupabaseClient {
  const client = getSupabaseAnon();
  if (!client) {
    throw new SupabaseUnavailableError();
  }
  return client;
}

/**
 * Creates a user-scoped Supabase client carrying the verified Supabase Auth JWT
 * so PostgreSQL Row Level Security (RLS) policies and storage policies enforce
 * the active user's identity directly in Supabase.
 */
export function createSupabaseUserClient(accessToken: string): SupabaseClient {
  if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_ANON_KEY?.trim()) {
    throw new SupabaseUnavailableError();
  }
  return createClient(
    process.env.SUPABASE_URL.trim(),
    process.env.SUPABASE_ANON_KEY.trim(),
    {
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
      auth: { autoRefreshToken: false, persistSession: false },
    }
  );
}

export async function logActivity(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    await admin.from('activity_logs').insert({
      actor_id: actorId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      metadata,
    });
  } catch {
    // Non-blocking audit insert
  }
}

export async function createNotification(
  userId: string,
  title: string,
  message: string,
  type: string,
  linkUrl: string | null = null,
  options?: {
    pushTitle?: string;
    pushBody?: string;
    skipPush?: boolean;
    category?: PushCategory;
  }
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  try {
    await admin.from('notifications').insert({
      user_id: userId,
      title,
      message,
      type,
      link_url: linkUrl,
    });
  } catch {
    // Non-blocking notification insert
  }

  if (!options?.skipPush) {
    void sendSanitizedWebPushToUser(
      userId,
      {
        title: options?.pushTitle || title,
        body: options?.pushBody || message,
        url: linkUrl || '/bildirimler',
        tag: `yp-${type}`,
      },
      { category: options?.category || 'general' }
    ).catch(() => {
      // Fault-tolerant background push dispatch
    });
  }
}

export function isMissingColumnError(err: { message?: string } | null | undefined, columnName: string): boolean {
  const msg = (err?.message || '').toLowerCase();
  return msg.includes(columnName.toLowerCase()) && (msg.includes('does not exist') || msg.includes('schema cache'));
}

export function formatSchemaCacheError(rawMessage: string): string {
  const lower = (rawMessage || '').toLowerCase();
  if (lower.includes('schema cache') || lower.includes('pgrst205') || lower.includes('does not exist')) {
    return `Veritabanı tabloları eksik veya Supabase şema önbelleği güncellenmemiş (${rawMessage}). Lütfen Sistem Durumu (/sistem-durumu) ekranındaki "Kurulum SQL'ini Kopyala" düğmesini kullanarak SQL'i Supabase SQL Editor'de çalıştırın.`;
  }
  return rawMessage;
}

const CORE_SCHEMA_TABLES = [
  'profiles',
  'classes',
  'class_memberships',
  'assignments',
  'submissions',
  'submission_files',
  'evaluations',
  'teacher_feedback',
  'notifications',
  'activity_logs',
  'evaluation_jobs',
] as const;

function generateJoinCodeForClass(className: string): string {
  const prefix = className.replace('-', '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `YP-${prefix}-${suffix}`;
}

export async function ensureFixedThreeClasses(
  admin: SupabaseClient,
  teacherId: string
): Promise<Array<{ id: string; name: string; grade_level: string | null }>> {
  const { data: existing } = await admin
    .from('classes')
    .select('id, name, grade_level')
    .eq('teacher_id', teacherId)
    .order('created_at', { ascending: true });

  const result = [...(existing ?? [])];
  const existingNames = new Set(result.map((c) => normalizeFixedClassName(c.name) || c.name));

  for (const fixedName of ALLOWED_CLASS_NAMES) {
    if (existingNames.has(fixedName)) continue;

    const { data: created } = await admin
      .from('classes')
      .insert({
        name: fixedName,
        grade_level: FIXED_GRADE_LEVEL,
        teacher_id: teacherId,
        join_code: generateJoinCodeForClass(fixedName),
        join_code_active: true,
        registrations_paused: false,
      })
      .select('id, name, grade_level')
      .maybeSingle();

    if (created) {
      result.push(created);
      existingNames.add(fixedName);
    }
  }

  return result;
}

export async function ensureTeacherStudentClassLinks(
  admin: SupabaseClient,
  teacherId: string
): Promise<number> {
  try {
    const classList = await ensureFixedThreeClasses(admin, teacherId);
    if (classList.length === 0) return 0;

    const { data: studentProfiles, error: stErr } = await admin
      .from('profiles')
      .select('id, grade_level')
      .eq('role', 'student')
      .eq('is_active', true);

    if (stErr || !studentProfiles || studentProfiles.length === 0) return 0;

    const studentIds = studentProfiles.map((s) => s.id);
    const { data: existingMemberships } = await admin
      .from('class_memberships')
      .select('student_id')
      .in('student_id', studentIds)
      .eq('status', 'active');

    const assignedSet = new Set((existingMemberships ?? []).map((m) => m.student_id));
    const unassigned = studentProfiles.filter((s) => !assignedSet.has(s.id));
    if (unassigned.length === 0) return 0;

    let linkedCount = 0;
    for (const student of unassigned) {
      const normalized = normalizeFixedClassName(student.grade_level);
      const matched =
        (normalized ? classList.find((c) => normalizeFixedClassName(c.name) === normalized) : undefined) ||
        classList.find((c) => c.name === '6-A') ||
        classList[0];

      if (matched) {
        const { error: insErr } = await admin.from('class_memberships').insert({
          class_id: matched.id,
          student_id: student.id,
          status: 'active',
        });
        if (!insErr) linkedCount++;
      }
    }

    return linkedCount;
  } catch {
    return 0;
  }
}

export async function isTeacherBootstrapped(): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  try {
    const { count, error } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .in('role', ['teacher', 'admin']);
    if (error) return false;
    return (count ?? 0) > 0;
  } catch {
    return false;
  }
}

export interface SupabaseHealthDetails {
  configured: boolean;
  postgresOk: boolean;
  postgresDetail: string;
  supabaseAuthOk: boolean;
  supabaseAuthDetail: string;
  supabaseStorageOk: boolean;
  supabaseStorageDetail: string;
  teacherBootstrapped: boolean;
  registeredUserCount: number;
  queueStatus: {
    ready: boolean;
    counts: Record<EvaluationJobStatus, number>;
    detail: string;
  };
}

const EMPTY_QUEUE_COUNTS: Record<EvaluationJobStatus, number> = {
  queued: 0,
  waiting_consent: 0,
  processing: 0,
  ocr_running: 0,
  ai_evaluating: 0,
  completed: 0,
  failed: 0,
};

export async function checkSystemHealth(): Promise<SupabaseHealthDetails> {
  const configured = isSupabaseConfigured();
  if (!configured) {
    return {
      configured: false,
      postgresOk: false,
      postgresDetail: 'SUPABASE_URL, SUPABASE_ANON_KEY ve SUPABASE_SERVICE_ROLE_KEY tanımlanmamış.',
      supabaseAuthOk: false,
      supabaseAuthDetail: 'Supabase Auth yapılandırılmamış (ortam değişkenleri eksik).',
      supabaseStorageOk: false,
      supabaseStorageDetail: 'Supabase Storage yapılandırılmamış (submission-files kovasına erişilemiyor).',
      teacherBootstrapped: false,
      registeredUserCount: 0,
      queueStatus: {
        ready: false,
        counts: { ...EMPTY_QUEUE_COUNTS },
        detail: 'Değerlendirme kuyruğu için Supabase PostgreSQL bağlantısı bekleniyor.',
      },
    };
  }

  const admin = getSupabaseAdmin()!;

  // 1. PostgreSQL & all 11 core tables schema probe
  let postgresOk = false;
  let postgresDetail = 'Bağlantı doğrulanıyor...';
  let teacherBootstrapped = false;
  let profileUserCount = 0;
  try {
    const [profRes, allProfRes, ...tableChecks] = await Promise.all([
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .in('role', ['teacher', 'admin']),
      admin.from('profiles').select('id', { count: 'exact', head: true }),
      ...CORE_SCHEMA_TABLES.map((tbl) =>
        admin
          .from(tbl)
          .select('id')
          .limit(1)
          .then(({ error, status }) => ({ tbl, error, status }))
      ),
    ]);

    const profErr = profRes.error;
    const teacherCount = profRes.count;
    const allProfilesCount = allProfRes.count;

    const missingTables = tableChecks
      .filter((t) => Boolean(t.error) || (typeof t.status === 'number' && t.status >= 400))
      .map((t) => t.tbl);
    if (profErr || (typeof profRes.status === 'number' && profRes.status >= 400)) {
      postgresDetail = formatSchemaCacheError(profErr?.message || `HTTP ${profRes.status} — public.profiles tablosuna erişilemedi`);
    } else if (missingTables.length > 0) {
      postgresDetail = `Bazı veritabanı tabloları şema önbelleğinde bulunamadı: ${missingTables.join(', ')}. Sistem Durumu sayfasındaki kurulum SQL'ini Supabase SQL Editor'de çalıştırıp NOTIFY pgrst, 'reload schema'; komutunu uygulayın.`;
    } else {
      postgresOk = true;
      teacherBootstrapped = (teacherCount ?? 0) > 0;
      profileUserCount = allProfilesCount ?? 0;
      postgresDetail = 'Supabase PostgreSQL bağlantısı ve tüm 11 tablo şeması aktif.';
    }
  } catch (err) {
    postgresDetail = `PostgreSQL bağlantı hatası: ${err instanceof Error ? err.message : 'Erişilemedi'}`;
  }

  // 2. Supabase Auth probe
  let supabaseAuthOk = false;
  let supabaseAuthDetail = 'Doğrulanıyor...';
  let authUserCount = 0;
  try {
    const { data: authList, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (error) {
      supabaseAuthDetail = `Supabase Auth hatası: ${error.message}`;
    } else {
      supabaseAuthOk = true;
      const totalFromAuth = (authList as { total?: number; users?: unknown[] } | null)?.total;
      authUserCount = typeof totalFromAuth === 'number' ? totalFromAuth : authList?.users?.length ?? 0;
      supabaseAuthDetail = 'Supabase Auth JWT doğrulaması ve kullanıcı yönetimi hazır.';
    }
  } catch (err) {
    supabaseAuthDetail = `Supabase Auth erişim hatası: ${err instanceof Error ? err.message : 'Erişilemedi'}`;
  }

  // 3. Supabase Storage private bucket probe (auto-create private bucket if missing)
  let supabaseStorageOk = false;
  let supabaseStorageDetail = 'Doğrulanıyor...';
  try {
    let { data: bucket, error } = await admin.storage.getBucket('submission-files');
    if (error || !bucket) {
      const { error: createErr } = await admin.storage.createBucket('submission-files', {
        public: false,
        fileSizeLimit: 10 * 1024 * 1024,
        allowedMimeTypes: ['image/jpeg', 'image/png'],
      });
      if (!createErr) {
        const retry = await admin.storage.getBucket('submission-files');
        bucket = retry.data;
        error = retry.error;
      }
    }
    if (error || !bucket) {
      supabaseStorageDetail = `submission-files kovası bulunamadı (${error?.message || 'SQL migration çalıştırın'}).`;
    } else if (bucket.public) {
      supabaseStorageDetail = 'UYARI: submission-files kovası herkese açık görünüyor! Private (public=false) olmalıdır.';
    } else {
      supabaseStorageOk = true;
      supabaseStorageDetail = 'Private submission-files Storage kovası aktif ve herkese kapalı.';
    }
  } catch (err) {
    supabaseStorageDetail = `Storage kontrol hatası: ${err instanceof Error ? err.message : 'Erişilemedi'}`;
  }

  // 4. Persistent evaluation_jobs queue probe
  const counts: Record<EvaluationJobStatus, number> = { ...EMPTY_QUEUE_COUNTS };
  let queueReady = false;
  let queueDetail = 'Kuyruk kontrol edilemedi.';
  try {
    const { data: jobs, error } = await admin.from('evaluation_jobs').select('job_status');
    if (error) {
      queueDetail = `Kuyruk tablosu okunamadı: ${error.message}`;
    } else {
      for (const row of jobs ?? []) {
        const status = row.job_status as EvaluationJobStatus;
        if (status in counts) counts[status]++;
      }
      queueReady = true;
      const pendingTotal = counts.queued + counts.waiting_consent + counts.processing + counts.ai_evaluating;
      queueDetail = `Kalıcı PostgreSQL kuyruğu aktif (${pendingTotal} bekleyen/işlenen, ${counts.completed} tamamlanan, ${counts.failed} hatalı).`;
    }
  } catch (err) {
    queueDetail = `Kuyruk erişim hatası: ${err instanceof Error ? err.message : 'Erişilemedi'}`;
  }

  return {
    configured: true,
    postgresOk,
    postgresDetail,
    supabaseAuthOk,
    supabaseAuthDetail,
    supabaseStorageOk,
    supabaseStorageDetail,
    teacherBootstrapped,
    registeredUserCount: Math.max(profileUserCount, authUserCount),
    queueStatus: {
      ready: queueReady,
      counts,
      detail: queueDetail,
    },
  };
}
