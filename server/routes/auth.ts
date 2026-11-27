import { Router } from 'express';
import {
  BootstrapTeacherSchema,
  ChangePasswordSchema,
  LoginSchema,
  RegisterStudentSchema,
  TeacherLoginSchema,
  TeacherResetPasswordSchema,
} from '../../src/shared/validation';
import {
  createNotification,
  createSupabaseUserClient,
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
import { generateJoinCode, safeCompareSecret } from '../utils/authCrypto';
import { syncStudentTriggeredDeadlines } from '../jobs/evaluationQueue';

const router = Router();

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
      .select('id, name, grade_level')
      .order('name', { ascending: true });

    if (error) {
      res.json({ classes: [] });
      return;
    }

    res.json({
      classes: (data ?? []).map((c) => ({
        id: String(c.id),
        name: String(c.name),
        gradeLevel: String(c.grade_level || ''),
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
    const joinCode = generateJoinCode();

    const { error: profErr } = await admin.from('profiles').insert({
      id: teacherId,
      full_name: parsed.data.fullName,
      email,
      grade_level: parsed.data.gradeLevel,
      role: 'teacher',
      is_active: true,
    });

    if (profErr) {
      await admin.auth.admin.deleteUser(teacherId);
      res.status(500).json({ error: `Öğretmen profili oluşturulamadı: ${formatSchemaCacheError(profErr.message)}` });
      return;
    }

    const { data: createdClass, error: classErr } = await admin
      .from('classes')
      .insert({
        name: parsed.data.className,
        grade_level: parsed.data.gradeLevel,
        teacher_id: teacherId,
        join_code: joinCode,
        join_code_active: true,
      })
      .select('id, name, join_code')
      .single();

    if (classErr || !createdClass) {
      await admin.from('profiles').delete().eq('id', teacherId);
      await admin.auth.admin.deleteUser(teacherId);
      res.status(500).json({ error: `İlk sınıf oluşturulamadı: ${formatSchemaCacheError(classErr?.message || 'Hata')}` });
      return;
    }

    // Auto-link any students who opened accounts prior to teacher registration
    await ensureTeacherStudentClassLinks(admin, teacherId);

    await logActivity(teacherId, 'teacher_bootstrapped', 'profile', teacherId, {
      className: parsed.data.className,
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
      initialClass: {
        id: createdClass.id,
        name: createdClass.name,
        joinCode: createdClass.join_code,
      },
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
        grade_level: '8. Sınıf',
        role: 'teacher',
        is_active: true,
      });

      if (profErr) {
        res.status(500).json({ error: `Öğretmen profili oluşturulamadı: ${formatSchemaCacheError(profErr.message)}` });
        return;
      }

      const { data: existingCls } = await admin
        .from('classes')
        .select('id')
        .eq('teacher_id', teacherId)
        .limit(1);

      if (!existingCls || existingCls.length === 0) {
        const { error: classErr } = await admin.from('classes').insert({
          name: '8-A',
          grade_level: '8. Sınıf',
          teacher_id: teacherId,
          join_code: generateJoinCode(),
          join_code_active: true,
        });
        if (classErr) {
          res.status(500).json({ error: `İlk sınıf oluşturulamadı: ${formatSchemaCacheError(classErr.message)}` });
          return;
        }
      }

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
      res.status(401).json({ error: 'Gmail veya şifre hatalı. Şifrenizi yenilemek için aşağıdaki bağlantıyı kullanabilirsiniz.' });
      return;
    }

    const profile = await loadUserProfile(data.user.id);
    if (!profile || (profile.role !== 'teacher' && profile.role !== 'admin')) {
      res.status(403).json({ error: 'Bu e-posta adresi öğretmen hesabına ait değildir.' });
      return;
    }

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
          grade_level: '8. Sınıf',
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
        grade_level: '8. Sınıf',
        role: 'teacher',
        is_active: true,
      });
      if (insErr) {
        res.status(500).json({ error: formatSchemaCacheError(insErr.message) });
        return;
      }
    }

    const { data: existingCls } = await admin
      .from('classes')
      .select('id')
      .eq('teacher_id', teacherId)
      .limit(1);

    if (!existingCls || existingCls.length === 0) {
      await admin.from('classes').insert({
        name: '8-A',
        grade_level: '8. Sınıf',
        teacher_id: teacherId,
        join_code: generateJoinCode(),
        join_code_active: true,
      });
    }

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
    } | null = null;

    if (normalizedJoinCode) {
      const { data: byCode, error: clsErr } = await admin
        .from('classes')
        .select('id, name, grade_level, teacher_id, join_code_active')
        .eq('join_code', normalizedJoinCode)
        .maybeSingle();

      if (clsErr) {
        res.status(500).json({ error: `Sınıf doğrulama hatası: ${clsErr.message}` });
        return;
      }

      if (!byCode || !byCode.join_code_active) {
        res.status(400).json({ error: 'Geçersiz veya devre dışı bırakılmış sınıf davet kodu.' });
        return;
      }
      classroom = byCode;
    } else if (selectedClassId) {
      const { data: byId, error: clsErr } = await admin
        .from('classes')
        .select('id, name, grade_level, teacher_id')
        .eq('id', selectedClassId)
        .maybeSingle();

      if (clsErr) {
        res.status(500).json({ error: `Sınıf doğrulama hatası: ${clsErr.message}` });
        return;
      }
      if (!byId) {
        res.status(400).json({ error: 'Seçilen sınıf bulunamadı.' });
        return;
      }
      classroom = byId;
    } else {
      // Try matching existing class by gradeLevel (e.g. "8-A")
      const { data: allClasses } = await admin
        .from('classes')
        .select('id, name, grade_level, teacher_id')
        .order('created_at', { ascending: true });

      const normGrade = gradeLevel.toLowerCase();
      classroom =
        (allClasses ?? []).find((c) => {
          const cName = c.name.trim().toLowerCase();
          const cGrade = (c.grade_level || '').trim().toLowerCase();
          return (
            cName === normGrade ||
            cName.startsWith(`${normGrade} `) ||
            cName.startsWith(`${normGrade}-`) ||
            cGrade === normGrade
          );
        }) ?? null;

      // If teacher already exists and student typed a new section like "8-B", create that class for Ahmet Hoca
      if (!classroom) {
        const { data: teacherRow } = await admin
          .from('profiles')
          .select('id')
          .in('role', ['teacher', 'admin'])
          .limit(1)
          .maybeSingle();

        if (teacherRow?.id) {
          const { data: autoClass } = await admin
            .from('classes')
            .insert({
              name: gradeLevel,
              grade_level: gradeLevel,
              teacher_id: teacherRow.id,
              join_code: generateJoinCode(),
              join_code_active: true,
            })
            .select('id, name, grade_level, teacher_id')
            .maybeSingle();

          if (autoClass) classroom = autoClass;
        }
      }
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
      res.status(401).json({ error: 'Şifre hatalı. Lütfen şifrenizi kontrol edip tekrar deneyin.' });
      return;
    }

    const profile = await loadUserProfile(data.user.id);
    if (!profile) {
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

      if (token) {
        const admin = requireSupabaseAdmin();
        await admin.auth.admin.signOut(token).catch(() => {});
      }
    }
  } finally {
    clearSupabaseSessionCookies(res);
    res.json({ ok: true });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const anon = requireSupabaseAnon();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) {
      res.status(400).json({ error: 'E-posta adresi gereklidir.' });
      return;
    }

    const baseUrl =
      process.env.APP_URL?.trim().replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
    const redirectTo = `${baseUrl}/sifre-sifirla`;

    const { error } = await anon.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      // Do not leak whether account exists unless rate-limited
      if (error.message.toLowerCase().includes('rate limit')) {
        res.status(429).json({ error: 'Çok sık parola sıfırlama isteği gönderildi. Lütfen bekleyin.' });
        return;
      }
    }

    res.json({
      ok: true,
      message:
        'Eğer bu e-posta adresine kayıtlı bir hesap varsa Supabase Auth üzerinden parola sıfırlama bağlantısı gönderildi.',
    });
  } catch (err) {
    sendError(res, err, 'Parola sıfırlama e-postası gönderilemedi.');
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();

    const accessToken =
      typeof req.body?.accessToken === 'string'
        ? req.body.accessToken.trim()
        : typeof req.body?.token === 'string'
          ? req.body.token.trim()
          : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if ((!accessToken && !code) || newPassword.length < 8) {
      res.status(400).json({
        error: 'Geçerli bir Supabase kurtarma bağlantısı ve en az 8 karakterli yeni parola gereklidir.',
      });
      return;
    }

    let userId: string | null = null;
    if (code) {
      const { data, error } = await anon.auth.exchangeCodeForSession(code);
      if (error || !data.user) {
        res.status(400).json({ error: 'Parola sıfırlama kodu geçersiz veya süresi dolmuş.' });
        return;
      }
      userId = data.user.id;
    } else if (accessToken) {
      const { data, error } = await admin.auth.getUser(accessToken);
      if (error || !data.user) {
        res.status(400).json({ error: 'Parola sıfırlama bağlantısı geçersiz veya süresi dolmuş.' });
        return;
      }
      userId = data.user.id;
    }

    if (!userId) {
      res.status(400).json({ error: 'Kullanıcı doğrulanamadı.' });
      return;
    }

    const { error: updateErr } = await admin.auth.admin.updateUserById(userId, {
      password: newPassword,
    });

    if (updateErr) {
      res.status(400).json({ error: `Parola güncellenemedi: ${updateErr.message}` });
      return;
    }

    clearSupabaseSessionCookies(res);
    await logActivity(userId, 'password_reset_completed', 'profile', userId);

    res.json({
      ok: true,
      message: 'Parolanız başarıyla güncellendi. Yeni parolanızla giriş yapabilirsiniz.',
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

export default router;
