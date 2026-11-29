import { Router } from 'express';
import {
  BootstrapTeacherSchema,
  ChangePasswordSchema,
  FIXED_GRADE_LEVEL,
  ForgotPasswordOtpSchema,
  LoginSchema,
  normalizeFixedClassName,
  RegisterStudentSchema,
  TeacherLoginSchema,
  TeacherResetPasswordSchema,
  UserPreferencesSchema,
  VerifyOtpResetPasswordSchema,
} from '../../src/shared/validation';
import {
  createNotification,
  createSupabaseUserClient,
  ensureFixedThreeClasses,
  ensureTeacherStudentClassLinks,
  formatSchemaCacheError,
  getSupabaseAdmin,
  isMissingColumnError,
  isSupabaseConfigured,
  isTeacherBootstrapped,
  logActivity,
  requireSupabaseAdmin,
  requireSupabaseAnon,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import {
  clearSupabaseSessionCookies,
  loadUserProfile,
  REFRESH_COOKIE_NAME,
  requireAuth,
  resolveAuthFromRequest,
  setSupabaseSessionCookies,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { createRateLimiter } from '../middleware/rateLimit';
import { safeCompareSecret } from '../utils/authCrypto';
import { syncStudentTriggeredDeadlines } from '../jobs/evaluationQueue';

const router = Router();

const forgotPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  maxRequests: 5,
  message: 'Çok fazla şifre sıfırlama kodu talep edildi. Lütfen 15 dakika sonra tekrar deneyin.',
  keyGenerator: (req) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown';
    return `${req.ip || 'unknown'}::${rawEmail}`;
  },
});

function sendError(res: import('express').Response, err: unknown, fallback = 'İşlem başarısız oldu.') {
  if (err instanceof SupabaseUnavailableError) {
    res.status(503).json({ error: err.message });
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: msg });
}

async function findAuthUserByEmail(
  admin: ReturnType<typeof requireSupabaseAdmin>,
  email: string
): Promise<{ id: string } | null> {
  const normalized = email.trim().toLowerCase();
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users || data.users.length === 0) break;
    const found = data.users.find((u) => (u.email || '').trim().toLowerCase() === normalized);
    if (found) return { id: found.id };
    if (data.users.length < 200) break;
  }
  return null;
}

router.get('/me', async (req, res) => {
  try {
    if (!isSupabaseConfigured()) {
      res.json({ authenticated: false, user: null, supabaseConfigured: false });
      return;
    }
    const auth = await resolveAuthFromRequest(req, res);
    if (auth?.user) {
      await syncStudentTriggeredDeadlines().catch(() => {});
    }
    res.json({
      authenticated: Boolean(auth),
      user: auth?.user ?? null,
      supabaseConfigured: true,
    });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.json({ authenticated: false, user: null, supabaseConfigured: false });
      return;
    }
    res.json({ authenticated: false, user: null, supabaseConfigured: true });
  }
});

/**
 * Public class selector list (id, name, gradeLevel only - zero join codes or PII)
 */
router.get('/public-classes', async (_req, res) => {
  try {
    if (!isSupabaseConfigured()) {
      res.json({ classes: [] });
      return;
    }
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.json({ classes: [] });
      return;
    }
    const { data, error } = await admin
      .from('classes')
      .select('id, name, grade_level, registrations_paused')
      .in('name', ['6-A', '6-B', '6-C'])
      .order('name', { ascending: true });

    if (error) {
      const fb = await admin
        .from('classes')
        .select('id, name, grade_level')
        .in('name', ['6-A', '6-B', '6-C'])
        .order('name', { ascending: true });
      if (fb.error) {
        res.json({ classes: [] });
        return;
      }
      res.json({
        classes: (fb.data ?? []).map((c) => ({
          id: String(c.id),
          name: String(c.name),
          gradeLevel: String(c.grade_level || FIXED_GRADE_LEVEL),
          registrationsPaused: false,
        })),
      });
      return;
    }

    res.json({
      classes: (data ?? []).map((c) => ({
        id: String(c.id),
        name: String(c.name),
        gradeLevel: String(c.grade_level || FIXED_GRADE_LEVEL),
        registrationsPaused: Boolean((c as { registrations_paused?: boolean }).registrations_paused),
      })),
    });
  } catch {
    res.json({ classes: [] });
  }
});

/**
 * Initial secure teacher account setup via Supabase Auth.
 * Strictly requires TEACHER_BOOTSTRAP_SECRET to be configured on server;
 * locks automatically once a teacher/admin profile exists.
 */
router.post('/bootstrap-teacher', async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const expectedSecret = process.env.TEACHER_BOOTSTRAP_SECRET?.trim();
    if (!expectedSecret) {
      res.status(403).json({
        error:
          'TEACHER_BOOTSTRAP_SECRET ortam değişkeni tanımlanmadığı için ilk öğretmen kurulumu kapalıdır.',
      });
      return;
    }

    if (await isTeacherBootstrapped()) {
      res.status(403).json({
        error:
          'İlk öğretmen kurulumu zaten tamamlanmıştır. Yeni öğretmen yalnızca mevcut yönetici tarafından eklenebilir.',
      });
      return;
    }

    const parsed = BootstrapTeacherSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz form verisi.' });
      return;
    }

    if (!safeCompareSecret(parsed.data.bootstrapSecret.trim(), expectedSecret)) {
      res.status(403).json({ error: 'Kurulum gizli anahtarı (TEACHER_BOOTSTRAP_SECRET) doğrulanamadı.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const restrictedEmail = process.env.INITIAL_TEACHER_EMAIL?.trim().toLowerCase();
    if (restrictedEmail && email !== restrictedEmail) {
      res.status(403).json({
        error: `İlk öğretmen hesabı yalnızca ${restrictedEmail} e-posta adresiyle oluşturulabilir.`,
      });
      return;
    }

    const { data: existingProfile } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingProfile) {
      res.status(409).json({ error: 'Bu e-posta adresi zaten kayıtlı.' });
      return;
    }

    const { data: authCreated, error: authCreateErr } = await admin.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.fullName,
        role: 'teacher',
      },
    });

    if (authCreateErr || !authCreated.user) {
      const status = authCreateErr?.message?.toLowerCase().includes('already') ? 409 : 400;
      res.status(status).json({
        error: authCreateErr?.message || 'Supabase Auth kullanıcı hesabı oluşturulamadı.',
      });
      return;
    }

    const teacherId = authCreated.user.id;

    const { error: profErr } = await admin.from('profiles').insert({
      id: teacherId,
      full_name: parsed.data.fullName,
      email,
      grade_level: FIXED_GRADE_LEVEL,
      role: 'teacher',
      is_active: true,
    });

    if (profErr) {
      await admin.auth.admin.deleteUser(teacherId);
      res.status(500).json({ error: `Öğretmen profili oluşturulamadı: ${formatSchemaCacheError(profErr.message)}` });
      return;
    }

    const fixedClasses = await ensureFixedThreeClasses(admin, teacherId);
    if (fixedClasses.length === 0) {
      await admin.from('profiles').delete().eq('id', teacherId);
      await admin.auth.admin.deleteUser(teacherId);
      res.status(500).json({ error: 'Sabit 6-A, 6-B, 6-C sınıfları oluşturulamadı.' });
      return;
    }

    const initialClass =
      fixedClasses.find((c) => c.name === parsed.data.className) ?? fixedClasses[0];

    // Auto-link any students who opened accounts prior to teacher registration
    await ensureTeacherStudentClassLinks(admin, teacherId);

    await logActivity(teacherId, 'teacher_bootstrapped', 'profile', teacherId, {
      classes: fixedClasses.map((c) => c.name),
    });

    const { data: signedIn, error: signInErr } = await anon.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (signInErr || !signedIn.session) {
      res.status(500).json({ error: 'Hesap oluşturuldu ancak oturum başlatılamadı.' });
      return;
    }

    setSupabaseSessionCookies(res, signedIn.session.access_token, signedIn.session.refresh_token);
    const profile = await loadUserProfile(teacherId);

    res.status(201).json({
      token: signedIn.session.access_token,
      user: profile,
      initialClass: initialClass
        ? {
            id: initialClass.id,
            name: initialClass.name,
            joinCode: '',
          }
        : null,
    });
  } catch (err) {
    sendError(res, err, 'İlk öğretmen kurulumu başarısız oldu.');
  }
});

/**
 * Ahmet Hoca 2-Field Login (Gmail + Şifre only, NO registration form).
 * On first login (before any teacher profile exists), validates against INITIAL_TEACHER_EMAIL
 * and automatically activates Ahmet Hoca's profile + default '8-A' class.
 */
router.post('/teacher-login', async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const parsed = TeacherLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Gmail ve şifre gereklidir.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const restrictedEmail = process.env.INITIAL_TEACHER_EMAIL?.trim().toLowerCase();
    const alreadyBootstrapped = await isTeacherBootstrapped();

    if (restrictedEmail && email !== restrictedEmail && !alreadyBootstrapped) {
      res.status(403).json({
        error: `Ahmet Hoca öğretmen girişi yalnızca yetkili e-posta adresi (${restrictedEmail}) ile yapılabilir.`,
      });
      return;
    }

    if (!alreadyBootstrapped) {
      if (!restrictedEmail) {
        res.status(403).json({
          error: 'İlk öğretmen girişi için sunucuda INITIAL_TEACHER_EMAIL ortam değişkeni tanımlanmalıdır.',
        });
        return;
      }

      // Check existing Auth user or create Ahmet Hoca account using only the 2 entered fields
      const existingAuth = await findAuthUserByEmail(admin, email);
      let teacherId: string;
      if (existingAuth) {
        teacherId = existingAuth.id;
        const { error: updErr } = await admin.auth.admin.updateUserById(teacherId, {
          password: parsed.data.password,
          email_confirm: true,
          user_metadata: { full_name: 'Ahmet Hoca', role: 'teacher' },
        });
        if (updErr) {
          res.status(400).json({ error: updErr.message });
          return;
        }
      } else {
        const { data: authCreated, error: authCreateErr } = await admin.auth.admin.createUser({
          email,
          password: parsed.data.password,
          email_confirm: true,
          user_metadata: { full_name: 'Ahmet Hoca', role: 'teacher' },
        });
        if (authCreateErr || !authCreated.user) {
          res.status(400).json({ error: authCreateErr?.message || 'Öğretmen hesabı oluşturulamadı.' });
          return;
        }
        teacherId = authCreated.user.id;
      }

      const { error: profErr } = await admin.from('profiles').upsert({
        id: teacherId,
        full_name: 'Ahmet Hoca',
        email,
        grade_level: FIXED_GRADE_LEVEL,
        role: 'teacher',
        is_active: true,
      });

      if (profErr) {
        res.status(500).json({ error: `Öğretmen profili oluşturulamadı: ${formatSchemaCacheError(profErr.message)}` });
        return;
      }

      await ensureFixedThreeClasses(admin, teacherId);
      await ensureTeacherStudentClassLinks(admin, teacherId);
      await logActivity(teacherId, 'teacher_first_login_activated', 'profile', teacherId);

      const { data: signedIn, error: signInErr } = await anon.auth.signInWithPassword({
        email,
        password: parsed.data.password,
      });
      if (signInErr || !signedIn.session) {
        res.status(500).json({ error: 'Öğretmen hesabı etkinleştirildi ancak oturum başlatılamadı.' });
        return;
      }

      setSupabaseSessionCookies(res, signedIn.session.access_token, signedIn.session.refresh_token);
      const profile = await loadUserProfile(teacherId);
      res.json({ token: signedIn.session.access_token, user: profile });
      return;
    }

    // Subsequent logins: standard 2-field Supabase Auth sign-in + teacher role check
    const { data, error } = await anon.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (error || !data.session || !data.user) {
      await logActivity(null, 'failed_login_attempt', 'profile', email, { email, portal: 'teacher' });
      res.status(401).json({ error: 'Gmail veya şifre hatalı. Şifrenizi yenilemek için aşağıdaki bağlantıyı kullanabilirsiniz.' });
      return;
    }

    const profile = await loadUserProfile(data.user.id);
    if (!profile || (profile.role !== 'teacher' && profile.role !== 'admin')) {
      await logActivity(data.user.id, 'unauthorized_role_access_attempt', 'route', '/api/auth/teacher-login', { email });
      res.status(403).json({ error: 'Bu e-posta adresi öğretmen hesabına ait değildir.' });
      return;
    }

    await ensureFixedThreeClasses(admin, profile.id);
    setSupabaseSessionCookies(res, data.session.access_token, data.session.refresh_token);
    res.json({ token: data.session.access_token, user: profile });
  } catch (err) {
    sendError(res, err, 'Öğretmen girişi başarısız oldu.');
  }
});

/**
 * Allows Ahmet Hoca to renew/set a new security password using TEACHER_BOOTSTRAP_SECRET.
 */
router.post('/teacher-reset-password', async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const expectedSecret = process.env.TEACHER_BOOTSTRAP_SECRET?.trim();
    if (!expectedSecret) {
      res.status(403).json({
        error: 'TEACHER_BOOTSTRAP_SECRET ortam değişkeni tanımlanmadığı için öğretmen şifre yenileme kapalıdır.',
      });
      return;
    }

    const parsed = TeacherResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz form verisi.' });
      return;
    }

    if (!safeCompareSecret(parsed.data.bootstrapSecret.trim(), expectedSecret)) {
      res.status(403).json({ error: 'Öğretmen güvenlik anahtarı (TEACHER_BOOTSTRAP_SECRET) doğrulanamadı.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const restrictedEmail = process.env.INITIAL_TEACHER_EMAIL?.trim().toLowerCase();
    if (restrictedEmail && email !== restrictedEmail) {
      res.status(403).json({
        error: `Öğretmen şifresi yalnızca yetkili adres (${restrictedEmail}) için yenilenebilir.`,
      });
      return;
    }

    let teacherId: string | null = null;
    const { data: existingProf, error: profQueryErr } = await admin
      .from('profiles')
      .select('id, role')
      .eq('email', email)
      .maybeSingle();

    if (profQueryErr) {
      res.status(500).json({ error: formatSchemaCacheError(profQueryErr.message) });
      return;
    }

    if (existingProf) {
      if (existingProf.role !== 'teacher' && existingProf.role !== 'admin') {
        res.status(403).json({ error: 'Bu e-posta bir öğrenci hesabına kayıtlıdır.' });
        return;
      }
      teacherId = existingProf.id;
    } else {
      const authUser = await findAuthUserByEmail(admin, email);
      if (authUser) teacherId = authUser.id;
    }

    if (teacherId) {
      const { error: updErr } = await admin.auth.admin.updateUserById(teacherId, {
        password: parsed.data.newPassword,
        email_confirm: true,
        user_metadata: { full_name: 'Ahmet Hoca', role: 'teacher' },
      });
      if (updErr) {
        res.status(400).json({ error: `Şifre yenilenemedi: ${updErr.message}` });
        return;
      }

      if (!existingProf) {
        const { error: upsertErr } = await admin.from('profiles').upsert({
          id: teacherId,
          full_name: 'Ahmet Hoca',
          email,
          grade_level: FIXED_GRADE_LEVEL,
          role: 'teacher',
          is_active: true,
        });
        if (upsertErr) {
          res.status(500).json({ error: formatSchemaCacheError(upsertErr.message) });
          return;
        }
      }
    } else {
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: parsed.data.newPassword,
        email_confirm: true,
        user_metadata: { full_name: 'Ahmet Hoca', role: 'teacher' },
      });
      if (createErr || !created.user) {
        res.status(400).json({ error: createErr?.message || 'Öğretmen hesabı oluşturulamadı.' });
        return;
      }
      teacherId = created.user.id;
      const { error: insErr } = await admin.from('profiles').insert({
        id: teacherId,
        full_name: 'Ahmet Hoca',
        email,
        grade_level: FIXED_GRADE_LEVEL,
        role: 'teacher',
        is_active: true,
      });
      if (insErr) {
        res.status(500).json({ error: formatSchemaCacheError(insErr.message) });
        return;
      }
    }

    await ensureFixedThreeClasses(admin, teacherId);
    await ensureTeacherStudentClassLinks(admin, teacherId);
    await logActivity(teacherId, 'teacher_security_password_renewed', 'profile', teacherId);

    const { data: signedIn, error: signInErr } = await anon.auth.signInWithPassword({
      email,
      password: parsed.data.newPassword,
    });
    if (signInErr || !signedIn.session) {
      res.status(500).json({ error: 'Şifre güncellendi ancak otomatik giriş yapılamadı.' });
      return;
    }

    setSupabaseSessionCookies(res, signedIn.session.access_token, signedIn.session.refresh_token);
    const profile = await loadUserProfile(teacherId);
    res.json({
      ok: true,
      token: signedIn.session.access_token,
      user: profile,
      message: 'Öğretmen güvenlik şifreniz yenilendi ve oturum açıldı.',
    });
  } catch (err) {
    sendError(res, err, 'Öğretmen güvenlik şifresi yenilenemedi.');
  }
});

/**
 * Public student registration ("Hesap Aç") via Supabase Auth.
 * Collects Gerçek Ad, Okul Numarası, Sınıf, Gmail/E-posta, Şifre (+ optional joinCode).
 * Role is strictly enforced as 'student'.
 */
router.post('/register', async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const parsed = RegisterStudentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz kayıt bilgileri.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const studentNumber = parsed.data.studentNumber.trim();
    const gradeLevel = parsed.data.gradeLevel.trim();
    const selectedClassId = parsed.data.classId?.trim() || '';
    const normalizedJoinCode = (parsed.data.joinCode || '').trim().toUpperCase();

    const { data: existingProfile, error: existingErr } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingErr) {
      res.status(500).json({ error: `Öğrenci profili oluşturulamadı: ${formatSchemaCacheError(existingErr.message)}` });
      return;
    }

    if (existingProfile) {
      res.status(409).json({ error: 'Bu e-posta adresiyle daha önce kayıt olunmuş.' });
      return;
    }

    let classroom: {
      id: string;
      name: string;
      grade_level: string;
      teacher_id: string;
      join_code_active?: boolean;
      registrations_paused?: boolean;
    } | null = null;

    if (normalizedJoinCode) {
      const { data: byCode, error: clsErr } = await admin
        .from('classes')
        .select('id, name, grade_level, teacher_id, join_code_active, registrations_paused')
        .eq('join_code', normalizedJoinCode)
        .maybeSingle();

      if (clsErr) {
        res.status(500).json({ error: `Sınıf doğrulama hatası: ${clsErr.message}` });
        return;
      }

      if (!byCode || !byCode.join_code_active) {
        await logActivity(null, 'invalid_join_code_attempt', 'class', normalizedJoinCode, {
          email,
          gradeLevel,
        });
        res.status(400).json({ error: 'Geçersiz veya devre dışı bırakılmış sınıf davet kodu.' });
        return;
      }
      if (!normalizeFixedClassName(byCode.name)) {
        res.status(400).json({ error: 'Yalnızca 6-A, 6-B veya 6-C sınıflarına kayıt olunabilir.' });
        return;
      }
      classroom = byCode;
    } else if (selectedClassId) {
      const { data: byId, error: clsErr } = await admin
        .from('classes')
        .select('id, name, grade_level, teacher_id, registrations_paused')
        .eq('id', selectedClassId)
        .maybeSingle();

      if (clsErr) {
        res.status(500).json({ error: `Sınıf doğrulama hatası: ${clsErr.message}` });
        return;
      }
      if (!byId || !normalizeFixedClassName(byId.name)) {
        res.status(400).json({ error: 'Seçilen sınıf bulunamadı (yalnızca 6-A, 6-B, 6-C geçerlidir).' });
        return;
      }
      classroom = byId;
    } else {
      // Match strictly among the 3 fixed classes (6-A, 6-B, 6-C)
      const { data: allClasses } = await admin
        .from('classes')
        .select('id, name, grade_level, teacher_id, registrations_paused')
        .in('name', ['6-A', '6-B', '6-C'])
        .order('name', { ascending: true });

      const targetName = normalizeFixedClassName(gradeLevel);
      classroom =
        (allClasses ?? []).find((c) => normalizeFixedClassName(c.name) === targetName) ?? null;

      if (!classroom) {
        const { data: teacherRow } = await admin
          .from('profiles')
          .select('id')
          .in('role', ['teacher', 'admin'])
          .limit(1)
          .maybeSingle();

        if (teacherRow?.id) {
          const fixedList = await ensureFixedThreeClasses(admin, teacherRow.id);
          const matched = fixedList.find((c) => normalizeFixedClassName(c.name) === targetName);
          if (matched) {
            classroom = {
              id: matched.id,
              name: matched.name,
              grade_level: matched.grade_level || FIXED_GRADE_LEVEL,
              teacher_id: teacherRow.id,
              registrations_paused: false,
            };
          }
        }
      }
    }

    if (classroom?.registrations_paused) {
      await logActivity(null, 'paused_class_registration_attempt', 'class', classroom.id, {
        className: classroom.name,
        email,
      });
      res.status(403).json({
        error: `${classroom.name} sınıfı için yeni öğrenci kayıtları öğretmen tarafından geçici olarak duraklatılmıştır.`,
      });
      return;
    }

    const { data: authCreated, error: authCreateErr } = await admin.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.fullName,
        grade_level: gradeLevel,
        student_number: studentNumber,
        role: 'student',
      },
    });

    if (authCreateErr || !authCreated.user) {
      const status = authCreateErr?.message?.toLowerCase().includes('already') ? 409 : 400;
      res.status(status).json({
        error:
          status === 409
            ? 'Bu e-posta adresiyle daha önce kayıt olunmuş.'
            : authCreateErr?.message || 'Öğrenci hesabı oluşturulamadı.',
      });
      return;
    }

    const studentId = authCreated.user.id;
    const resolvedGrade = classroom?.name || gradeLevel;

    // Server ALWAYS enforces 'student' role regardless of any extra body payload
    let { error: profErr } = await admin.from('profiles').insert({
      id: studentId,
      full_name: parsed.data.fullName,
      email,
      grade_level: resolvedGrade,
      student_number: studentNumber,
      role: 'student',
      is_active: true,
    });

    if (profErr && isMissingColumnError(profErr, 'student_number')) {
      const retry = await admin.from('profiles').insert({
        id: studentId,
        full_name: parsed.data.fullName,
        email,
        grade_level: resolvedGrade,
        role: 'student',
        is_active: true,
      });
      profErr = retry.error;
    }

    if (profErr) {
      await admin.auth.admin.deleteUser(studentId);
      res.status(500).json({ error: `Öğrenci profili oluşturulamadı: ${formatSchemaCacheError(profErr.message)}` });
      return;
    }

    if (classroom) {
      const { error: memberErr } = await admin.from('class_memberships').insert({
        class_id: classroom.id,
        student_id: studentId,
        status: 'active',
      });

      if (memberErr) {
        await admin.from('profiles').delete().eq('id', studentId);
        await admin.auth.admin.deleteUser(studentId);
        res.status(500).json({ error: `Sınıf üyeliği kaydedilemedi: ${memberErr.message}` });
        return;
      }

      await createNotification(
        classroom.teacher_id,
        'Yeni Öğrenci Katıldı',
        `${parsed.data.fullName} (Okul No: ${studentNumber}, ${classroom.name}), sınıfa kayıt oldu.`,
        'student_joined',
        '/ogretmen/ogrenciler'
      );

      await logActivity(studentId, 'student_registered', 'class', classroom.id, {
        gradeLevel: resolvedGrade,
        studentNumber,
      });
    } else {
      await logActivity(studentId, 'student_registered', 'profile', studentId, {
        gradeLevel: resolvedGrade,
        studentNumber,
      });
    }

    const { data: signedIn, error: signInErr } = await anon.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (signInErr || !signedIn.session) {
      res.status(500).json({ error: 'Kayıt oluşturuldu ancak oturum başlatılamadı.' });
      return;
    }

    setSupabaseSessionCookies(res, signedIn.session.access_token, signedIn.session.refresh_token);
    const profile = await loadUserProfile(studentId);

    res.status(201).json({
      token: signedIn.session.access_token,
      user: profile,
    });
  } catch (err) {
    sendError(res, err, 'Öğrenci kaydı tamamlanamadı.');
  }
});

router.post('/login', async (req, res) => {
  try {
    const anon = requireSupabaseAnon();
    const admin = requireSupabaseAdmin();

    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz giriş bilgisi.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();

    // Check if account exists in profiles or Supabase Auth before attempting sign-in
    const { data: existingProfile } = await admin
      .from('profiles')
      .select('id, is_active')
      .eq('email', email)
      .maybeSingle();

    if (!existingProfile) {
      const authUser = await findAuthUserByEmail(admin, email);
      if (!authUser) {
        res.status(404).json({
          error: 'Bu hesap yok. Lütfen kayıt olun (hesap açın).',
          code: 'ACCOUNT_NOT_FOUND',
          email,
        });
        return;
      }
    }

    const { data, error } = await anon.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (error || !data.session || !data.user) {
      await logActivity(existingProfile?.id ?? null, 'failed_login_attempt', 'profile', existingProfile?.id ?? email, {
        email,
        portal: 'student',
      });
      res.status(401).json({ error: 'Şifre hatalı. Lütfen şifrenizi kontrol edip tekrar deneyin.' });
      return;
    }

    const profile = await loadUserProfile(data.user.id);
    if (!profile) {
      await logActivity(data.user.id, 'suspended_account_login_attempt', 'profile', data.user.id, { email });
      res.status(403).json({
        error: 'Hesabınız öğretmen tarafından askıya alınmış veya profil kaydı bulunamadı.',
      });
      return;
    }

    if (
      parsed.data.classId &&
      profile.role === 'student' &&
      profile.classId !== parsed.data.classId
    ) {
      await logActivity(profile.id, 'cross_class_login_attempt', 'class', parsed.data.classId, {
        actualClassId: profile.classId,
        actualClassName: profile.className,
        attemptedClassId: parsed.data.classId,
      });
      res.status(403).json({
        error: `Bu hesap seçtiğiniz sınıfa kayıtlı değil (${profile.className || 'sınıf atanmamış'}). Lütfen kendi sınıfınızdan giriş yapınız.`,
      });
      return;
    }

    setSupabaseSessionCookies(res, data.session.access_token, data.session.refresh_token);

    res.json({
      token: data.session.access_token,
      user: profile,
    });
  } catch (err) {
    sendError(res, err, 'Giriş yapılamadı.');
  }
});

/**
 * Secret-gated full reset of all test users, classes, assignments, submissions, and private files.
 * Strictly requires TEACHER_BOOTSTRAP_SECRET to prevent unauthorized wipes.
 */
router.post('/reset-users', async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const expectedSecret = process.env.TEACHER_BOOTSTRAP_SECRET?.trim();

    if (!expectedSecret) {
      res.status(403).json({
        error: 'TEACHER_BOOTSTRAP_SECRET tanımlanmadığı için kullanıcı sıfırlama işlemi kapalıdır.',
      });
      return;
    }

    const providedSecret = typeof req.body?.bootstrapSecret === 'string' ? req.body.bootstrapSecret.trim() : '';
    if (!providedSecret || !safeCompareSecret(providedSecret, expectedSecret)) {
      res.status(403).json({ error: 'Kurulum gizli anahtarı (TEACHER_BOOTSTRAP_SECRET) doğrulanamadı.' });
      return;
    }

    // 1. Remove private storage files
    try {
      const { data: topFolders } = await admin.storage.from('submission-files').list('', { limit: 1000 });
      const pathsToRemove: string[] = [];
      for (const item of topFolders ?? []) {
        if (!item.id) {
          const { data: subItems } = await admin.storage.from('submission-files').list(item.name, { limit: 1000 });
          for (const sub of subItems ?? []) {
            if (!sub.id) {
              const { data: leafItems } = await admin.storage
                .from('submission-files')
                .list(`${item.name}/${sub.name}`, { limit: 1000 });
              for (const leaf of leafItems ?? []) {
                pathsToRemove.push(`${item.name}/${sub.name}/${leaf.name}`);
              }
            } else {
              pathsToRemove.push(`${item.name}/${sub.name}`);
            }
          }
        } else {
          pathsToRemove.push(item.name);
        }
      }
      if (pathsToRemove.length > 0) {
        await admin.storage.from('submission-files').remove(pathsToRemove);
      }
    } catch {
      // Continue cleanup even if storage bucket is empty
    }

    // 2. Delete dependent PostgreSQL tables in FK order
    const tablesInOrder = [
      'activity_logs',
      'notifications',
      'teacher_feedback',
      'evaluations',
      'evaluation_jobs',
      'submission_files',
      'submissions',
      'assignments',
      'class_memberships',
      'classes',
      'profiles',
    ];
    for (const tbl of tablesInOrder) {
      const { error } = await admin.from(tbl).delete().neq('id', '00000000-0000-0000-0000-000000000000');
      if (error) {
        res.status(500).json({ error: `${tbl} tablosu temizlenemedi: ${error.message}` });
        return;
      }
    }

    // 3. Delete all Supabase Auth users across pages
    let deletedUsers = 0;
    for (let guard = 0; guard < 25; guard++) {
      const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      if (listErr) {
        res.status(500).json({ error: `Auth kullanıcıları listelenemedi: ${listErr.message}` });
        return;
      }
      const users = listData?.users ?? [];
      if (users.length === 0) break;
      for (const u of users) {
        const { error: delErr } = await admin.auth.admin.deleteUser(u.id);
        if (!delErr) deletedUsers++;
      }
    }

    clearSupabaseSessionCookies(res);
    res.json({
      ok: true,
      deletedUsers,
      message: `Tüm test hesapları (${deletedUsers} kişi) ve veriler sıfırlandı. Artık sıfırdan kayıt olabilirsiniz.`,
    });
  } catch (err) {
    sendError(res, err, 'Kullanıcılar sıfırlanamadı.');
  }
});

router.post('/refresh', async (req, res) => {
  try {
    const anon = requireSupabaseAnon();
    const refreshToken =
      (typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string' && req.cookies[REFRESH_COOKIE_NAME]) ||
      (typeof req.body?.refreshToken === 'string' && req.body.refreshToken.trim()) ||
      null;

    if (!refreshToken) {
      res.status(401).json({ error: 'Yenileme belirteci bulunamadı.' });
      return;
    }

    const { data, error } = await anon.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) {
      clearSupabaseSessionCookies(res);
      res.status(401).json({ error: 'Oturum süresi dolmuş. Lütfen tekrar giriş yapın.' });
      return;
    }

    const profile = await loadUserProfile(data.user.id);
    if (!profile) {
      clearSupabaseSessionCookies(res);
      res.status(403).json({ error: 'Hesabınız aktif değil.' });
      return;
    }

    setSupabaseSessionCookies(res, data.session.access_token, data.session.refresh_token);
    res.json({
      token: data.session.access_token,
      user: profile,
    });
  } catch (err) {
    sendError(res, err, 'Oturum yenilenemedi.');
  }
});

router.post('/logout', async (req, res) => {
  try {
    if (isSupabaseConfigured()) {
      const authHeader = req.get('authorization');
      const token =
        (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
        (typeof req.cookies?.yp_sb_access === 'string' ? req.cookies.yp_sb_access : null);

      const admin = requireSupabaseAdmin();
      const pushEndpoint = typeof req.body?.pushEndpoint === 'string' ? req.body.pushEndpoint.trim() : '';

      if (token) {
        if (pushEndpoint) {
          const { data: userData } = await admin.auth.getUser(token).catch(() => ({ data: { user: null } }));
          if (userData?.user?.id) {
            await admin
              .from('push_subscriptions')
              .delete()
              .eq('user_id', userData.user.id)
              .eq('endpoint', pushEndpoint)
              .then(() => {}, () => {});
          }
        }
        await admin.auth.admin.signOut(token).catch(() => {});
      }
    }
  } finally {
    clearSupabaseSessionCookies(res);
    res.json({ ok: true });
  }
});

router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  try {
    const anon = requireSupabaseAnon();
    const parsed = ForgotPasswordOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçerli bir e-posta adresi gereklidir.' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();

    const { error } = await anon.auth.resetPasswordForEmail(email);
    if (error && error.message.toLowerCase().includes('rate limit')) {
      res.status(429).json({ error: 'Çok sık doğrulama kodu istendi. Lütfen birkaç dakika bekleyin.' });
      return;
    }

    // Uniform 200 response so account existence is never leaked
    res.json({
      ok: true,
      message:
        'Eğer bu e-posta adresine kayıtlı bir hesap varsa, 6 haneli doğrulama kodu e-posta adresinize gönderildi.',
    });
  } catch (err) {
    sendError(res, err, 'Doğrulama kodu gönderilemedi.');
  }
});

router.post('/reset-password', forgotPasswordLimiter, async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const parsed = VerifyOtpResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'E-posta, 6 haneli doğrulama kodu ve en az 8 karakterli şifre gereklidir.',
      });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const token = parsed.data.token.trim();
    const newPassword = parsed.data.password;

    const { data, error } = await anon.auth.verifyOtp({
      email,
      token,
      type: 'recovery',
    });

    if (error || !data?.user) {
      await logActivity(null, 'failed_password_reset_otp_attempt', 'profile', email, { email });
      res.status(400).json({ error: 'Doğrulama kodu geçersiz veya süresi dolmuş.' });
      return;
    }

    const userId = data.user.id;
    const { error: updateErr } = await admin.auth.admin.updateUserById(userId, {
      password: newPassword,
    });

    if (updateErr) {
      res.status(400).json({ error: `Parola güncellenemedi: ${updateErr.message}` });
      return;
    }

    if (data.session?.access_token) {
      await admin.auth.admin.signOut(data.session.access_token, 'global').catch(() => {});
    }

    clearSupabaseSessionCookies(res);
    await logActivity(userId, 'password_reset_completed_otp', 'profile', userId);

    res.json({
      ok: true,
      message: 'Parolanız 6 haneli kodla doğrulandı ve başarıyla güncellendi. Yeni parolanızla giriş yapabilirsiniz.',
    });
  } catch (err) {
    sendError(res, err, 'Parola güncellenemedi.');
  }
});

router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    if (fullName.length < 3 || fullName.length > 80) {
      res.status(400).json({ error: 'Ad ve soyad 3 ile 80 karakter arasında olmalıdır.' });
      return;
    }

    // Use user-scoped Supabase client so RLS & role immutability triggers enforce permissions in Postgres
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: updated, error } = await userClient
      .from('profiles')
      .update({ full_name: fullName })
      .eq('id', req.user!.id)
      .select('updated_at')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message || 'Profil güncellenemedi.' });
      return;
    }

    await logActivity(req.user!.id, 'profile_updated', 'profile', req.user!.id);

    res.json({
      user: { ...req.user!, fullName, updatedAt: updated.updated_at },
    });
  } catch (err) {
    sendError(res, err, 'Profil güncellenemedi.');
  }
});

router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const parsed = ChangePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz şifre bilgisi.' });
      return;
    }

    const { error: verifyErr } = await anon.auth.signInWithPassword({
      email: req.user!.email,
      password: parsed.data.currentPassword,
    });
    if (verifyErr) {
      res.status(401).json({ error: 'Mevcut şifreniz doğrulanamadı.' });
      return;
    }

    const { error: updateErr } = await admin.auth.admin.updateUserById(req.user!.id, {
      password: parsed.data.newPassword,
    });
    if (updateErr) {
      res.status(400).json({ error: `Şifre yenilenemedi: ${updateErr.message}` });
      return;
    }

    const { data: reSigned } = await anon.auth.signInWithPassword({
      email: req.user!.email,
      password: parsed.data.newPassword,
    });
    if (reSigned.session) {
      setSupabaseSessionCookies(res, reSigned.session.access_token, reSigned.session.refresh_token);
    }

    await logActivity(req.user!.id, 'password_changed', 'profile', req.user!.id);
    res.json({
      ok: true,
      message: 'Güvenlik şifreniz başarıyla yenilendi.',
    });
  } catch (err) {
    sendError(res, err, 'Şifre yenilenemedi.');
  }
});

router.get('/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data, error } = await userClient
      .from('user_preferences')
      .select('theme, push_enabled, assignment_reminders, result_notifications, teacher_announcements, font_scale, high_contrast, reduced_motion, updated_at')
      .eq('user_id', req.user!.id)
      .maybeSingle();

    if (error && !isMissingColumnError(error, 'user_preferences')) {
      // Table might not exist yet if SQL 004 hasn't been executed; return safe defaults without crashing
      res.json({
        preferences: {
          theme: 'light',
          pushEnabled: false,
          assignmentReminders: true,
          resultNotifications: true,
          teacherAnnouncements: true,
          fontScale: 'normal',
          highContrast: false,
          reducedMotion: false,
        },
      });
      return;
    }

    res.json({
      preferences: {
        theme: (data?.theme as 'light' | 'dark' | 'system') || 'light',
        pushEnabled: Boolean(data?.push_enabled ?? false),
        assignmentReminders: Boolean(data?.assignment_reminders ?? true),
        resultNotifications: Boolean(data?.result_notifications ?? true),
        teacherAnnouncements: Boolean(data?.teacher_announcements ?? true),
        fontScale: (data?.font_scale as 'normal' | 'large') || 'normal',
        highContrast: Boolean(data?.high_contrast ?? false),
        reducedMotion: Boolean(data?.reduced_motion ?? false),
        updatedAt: data?.updated_at ? String(data.updated_at) : undefined,
      },
    });
  } catch (err) {
    sendError(res, err, 'Kişisel tercihler okunamadı.');
  }
});

router.patch('/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = UserPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz tercih bilgisi.' });
      return;
    }

    const userClient = createSupabaseUserClient(req.accessToken!);
    const payload: Record<string, unknown> = {
      user_id: req.user!.id,
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.theme !== undefined) payload.theme = parsed.data.theme;
    if (parsed.data.pushEnabled !== undefined) payload.push_enabled = parsed.data.pushEnabled;
    if (parsed.data.assignmentReminders !== undefined) payload.assignment_reminders = parsed.data.assignmentReminders;
    if (parsed.data.resultNotifications !== undefined) payload.result_notifications = parsed.data.resultNotifications;
    if (parsed.data.teacherAnnouncements !== undefined) payload.teacher_announcements = parsed.data.teacherAnnouncements;
    if (parsed.data.fontScale !== undefined) payload.font_scale = parsed.data.fontScale;
    if (parsed.data.highContrast !== undefined) payload.high_contrast = parsed.data.highContrast;
    if (parsed.data.reducedMotion !== undefined) payload.reduced_motion = parsed.data.reducedMotion;

    const { data, error } = await userClient
      .from('user_preferences')
      .upsert(payload, { onConflict: 'user_id' })
      .select('theme, push_enabled, assignment_reminders, result_notifications, teacher_announcements, font_scale, high_contrast, reduced_motion, updated_at')
      .single();

    if (error || !data) {
      res.status(400).json({ error: formatSchemaCacheError(error?.message || 'Tercihler kaydedilemedi.') });
      return;
    }

    res.json({
      preferences: {
        theme: (data.theme as 'light' | 'dark' | 'system') || 'light',
        pushEnabled: Boolean(data.push_enabled),
        assignmentReminders: Boolean(data.assignment_reminders),
        resultNotifications: Boolean(data.result_notifications),
        teacherAnnouncements: Boolean(data.teacher_announcements),
        fontScale: (data.font_scale as 'normal' | 'large') || 'normal',
        highContrast: Boolean(data.high_contrast),
        reducedMotion: Boolean(data.reduced_motion),
        updatedAt: data.updated_at ? String(data.updated_at) : undefined,
      },
    });
  } catch (err) {
    sendError(res, err, 'Kişisel tercihler kaydedilemedi.');
  }
});

export default router;
