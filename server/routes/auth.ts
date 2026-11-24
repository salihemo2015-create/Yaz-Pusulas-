import { Router } from 'express';
import crypto from 'node:crypto';
import {
  BootstrapTeacherSchema,
  LoginSchema,
  RegisterStudentSchema,
} from '../../src/shared/validation';
import {
  createNotification,
  ensureDemoWorkspace,
  getDb,
  isTeacherBootstrapped,
  logActivity,
} from '../services/db';
import {
  clearSessionCookie,
  requireAuth,
  resolveUserFromRequest,
  setSessionCookie,
  type AuthenticatedRequest,
} from '../middleware/auth';
import {
  generateJoinCode,
  hashPassword,
  signSessionToken,
  verifyPassword,
} from '../utils/authCrypto';

const router = Router();

router.get('/me', async (req, res) => {
  const user = await resolveUserFromRequest(req);
  res.json({ authenticated: Boolean(user), user: user ?? null });
});

/**
 * Initial secure teacher account setup.
 * Locks automatically once a real teacher exists in the database.
 */
router.post('/bootstrap-teacher', (req, res) => {
  if (isTeacherBootstrapped()) {
    res.status(403).json({
      error: 'İlk öğretmen kurulumu zaten tamamlanmıştır. Yeni öğretmen yalnızca mevcut yönetici tarafından eklenebilir.',
    });
    return;
  }

  const parsed = BootstrapTeacherSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz form verisi.' });
    return;
  }

  const expectedSecret = process.env.TEACHER_BOOTSTRAP_SECRET?.trim();
  if (expectedSecret && parsed.data.bootstrapSecret?.trim() !== expectedSecret) {
    res.status(403).json({ error: 'Kurulum gizli anahtarı (TEACHER_BOOTSTRAP_SECRET) doğrulanamadı.' });
    return;
  }

  const restrictedEmail = process.env.INITIAL_TEACHER_EMAIL?.trim().toLowerCase();
  if (restrictedEmail && parsed.data.email.toLowerCase() !== restrictedEmail) {
    res.status(403).json({ error: `İlk öğretmen hesabı yalnızca ${restrictedEmail} adresiyle oluşturulabilir.` });
    return;
  }

  const db = getDb();
  const existingEmail = db
    .prepare('SELECT id FROM profiles WHERE lower(email) = lower(?)')
    .get(parsed.data.email);
  if (existingEmail) {
    res.status(409).json({ error: 'Bu e-posta adresi zaten kayıtlı.' });
    return;
  }

  const now = new Date().toISOString();
  const teacherId = crypto.randomUUID();
  const classId = crypto.randomUUID();
  const joinCode = generateJoinCode();
  const passwordHash = hashPassword(parsed.data.password);

  db.prepare(
    'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)'
  ).run(teacherId, parsed.data.fullName, parsed.data.email.toLowerCase(), passwordHash, 'teacher', now, now);

  db.prepare(
    'INSERT INTO classes (id, name, grade_level, teacher_id, join_code, join_code_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
  ).run(classId, parsed.data.className, parsed.data.gradeLevel, teacherId, joinCode, now);

  logActivity(teacherId, 'teacher_bootstrapped', 'profile', teacherId, {
    className: parsed.data.className,
  });

  const token = signSessionToken({
    sub: teacherId,
    role: 'teacher',
    email: parsed.data.email.toLowerCase(),
    isDemo: false,
  });
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    user: {
      id: teacherId,
      fullName: parsed.data.fullName,
      email: parsed.data.email.toLowerCase(),
      role: 'teacher',
      isActive: true,
      isDemo: false,
      createdAt: now,
      updatedAt: now,
    },
    initialClass: { id: classId, name: parsed.data.className, joinCode },
  });
});

/**
 * Public registration — strictly restricted to 'student' role with a valid class join code.
 */
router.post('/register', (req, res) => {
  const parsed = RegisterStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz kayıt bilgileri.' });
    return;
  }

  const db = getDb();
  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare('SELECT id FROM profiles WHERE lower(email) = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Bu e-posta adresiyle daha önce kayıt olunmuş.' });
    return;
  }

  const classroom = db
    .prepare('SELECT id, name, grade_level, teacher_id, join_code_active FROM classes WHERE upper(join_code) = upper(?)')
    .get(parsed.data.joinCode.trim()) as
    | { id: string; name: string; grade_level: string; teacher_id: string; join_code_active: number }
    | undefined;

  if (!classroom || !classroom.join_code_active) {
    res.status(400).json({ error: 'Geçersiz veya devre dışı bırakılmış sınıf davet kodu.' });
    return;
  }

  const now = new Date().toISOString();
  const studentId = crypto.randomUUID();
  const passwordHash = hashPassword(parsed.data.password);

  // Server ALWAYS enforces 'student' role regardless of client payload
  db.prepare(
    'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)'
  ).run(studentId, parsed.data.fullName, email, passwordHash, 'student', now, now);

  db.prepare(
    'INSERT INTO class_memberships (id, class_id, student_id, joined_at, status) VALUES (?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), classroom.id, studentId, now, 'active');

  createNotification(
    classroom.teacher_id,
    'Yeni Öğrenci Katıldı',
    `${parsed.data.fullName} (${parsed.data.gradeLevel}), "${classroom.name}" sınıfınıza davet kodu ile katıldı.`,
    'student_joined',
    '/ogretmen/ogrenciler'
  );

  logActivity(studentId, 'student_registered', 'class', classroom.id, {
    gradeLevel: parsed.data.gradeLevel,
  });

  const token = signSessionToken({ sub: studentId, role: 'student', email, isDemo: false });
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    user: {
      id: studentId,
      fullName: parsed.data.fullName,
      email,
      role: 'student',
      isActive: true,
      isDemo: false,
      classId: classroom.id,
      className: classroom.name,
      gradeLevel: classroom.grade_level,
      createdAt: now,
      updatedAt: now,
    },
  });
});

router.post('/login', (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz giriş bilgisi.' });
    return;
  }

  const db = getDb();
  const email = parsed.data.email.toLowerCase();
  const userRow = db
    .prepare(
      `SELECT p.id, p.full_name, p.email, p.password_hash, p.role, p.is_active, p.is_demo, p.created_at, p.updated_at,
              cm.class_id, c.name as class_name, c.grade_level
       FROM profiles p
       LEFT JOIN class_memberships cm ON cm.student_id = p.id AND cm.status = 'active'
       LEFT JOIN classes c ON c.id = cm.class_id
       WHERE lower(p.email) = ?`
    )
    .get(email) as
    | {
        id: string;
        full_name: string;
        email: string;
        password_hash: string;
        role: 'teacher' | 'student' | 'admin';
        is_active: number;
        is_demo: number;
        created_at: string;
        updated_at: string;
        class_id: string | null;
        class_name: string | null;
        grade_level: string | null;
      }
    | undefined;

  if (!userRow || userRow.is_demo === 1 || !verifyPassword(parsed.data.password, userRow.password_hash)) {
    res.status(401).json({ error: 'E-posta adresi veya parola hatalı.' });
    return;
  }

  if (!userRow.is_active) {
    res.status(403).json({ error: 'Hesabınız öğretmen tarafından askıya alınmış. Lütfen öğretmeninizle iletişime geçin.' });
    return;
  }

  const token = signSessionToken({
    sub: userRow.id,
    role: userRow.role,
    email: userRow.email,
    isDemo: false,
  });
  setSessionCookie(res, token);

  res.json({
    token,
    user: {
      id: userRow.id,
      fullName: userRow.full_name,
      email: userRow.email,
      role: userRow.role,
      isActive: true,
      isDemo: false,
      classId: userRow.class_id,
      className: userRow.class_name,
      gradeLevel: userRow.grade_level,
      createdAt: userRow.created_at,
      updatedAt: userRow.updated_at,
    },
  });
});

/**
 * Explicit Demo Mode entry — clearly isolated from production accounts with no hardcoded passwords.
 */
router.post('/demo-login', (req, res) => {
  const roleParam = req.body?.role === 'teacher' ? 'teacher' : 'student';
  const demo = ensureDemoWorkspace();
  const targetId = roleParam === 'teacher' ? demo.teacherId : demo.studentId;
  const db = getDb();

  const userRow = db
    .prepare(
      `SELECT p.id, p.full_name, p.email, p.role, p.is_active, p.is_demo, p.created_at, p.updated_at,
              cm.class_id, c.name as class_name, c.grade_level
       FROM profiles p
       LEFT JOIN class_memberships cm ON cm.student_id = p.id AND cm.status = 'active'
       LEFT JOIN classes c ON c.id = cm.class_id
       WHERE p.id = ?`
    )
    .get(targetId) as {
    id: string;
    full_name: string;
    email: string;
    role: 'teacher' | 'student' | 'admin';
    is_active: number;
    is_demo: number;
    created_at: string;
    updated_at: string;
    class_id: string | null;
    class_name: string | null;
    grade_level: string | null;
  };

  const token = signSessionToken({
    sub: userRow.id,
    role: userRow.role,
    email: userRow.email,
    isDemo: true,
  });
  setSessionCookie(res, token);

  res.json({
    token,
    user: {
      id: userRow.id,
      fullName: userRow.full_name,
      email: userRow.email,
      role: userRow.role,
      isActive: true,
      isDemo: true,
      classId: userRow.class_id,
      className: userRow.class_name,
      gradeLevel: userRow.grade_level,
      createdAt: userRow.created_at,
      updatedAt: userRow.updated_at,
    },
  });
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.post('/forgot-password', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email) {
    res.status(400).json({ error: 'E-posta adresi gereklidir.' });
    return;
  }

  const db = getDb();
  const user = db.prepare('SELECT id, is_demo FROM profiles WHERE lower(email) = ?').get(email) as
    | { id: string; is_demo: number }
    | undefined;

  if (user && user.is_demo === 0) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

    db.prepare(
      'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), user.id, tokenHash, expiresAt, now.toISOString());

    logActivity(user.id, 'password_reset_requested', 'profile', user.id);

    // Note: When SMTP/Supabase email is not configured in preview, return reset link hint only for local non-production testing if explicitly requested
    res.json({
      ok: true,
      message: 'Eğer bu e-posta adresine kayıtlı bir hesap varsa parola sıfırlama bağlantısı oluşturuldu.',
      previewResetToken: process.env.NODE_ENV !== 'production' ? rawToken : undefined,
    });
    return;
  }

  res.json({
    ok: true,
    message: 'Eğer bu e-posta adresine kayıtlı bir hesap varsa parola sıfırlama bağlantısı oluşturuldu.',
  });
});

router.post('/reset-password', (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!token || newPassword.length < 8) {
    res.status(400).json({ error: 'Geçerli bir sıfırlama kodu ve en az 8 karakterli yeni parola giriniz.' });
    return;
  }

  const db = getDb();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const nowIso = new Date().toISOString();
  const resetRow = db
    .prepare(
      'SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?'
    )
    .get(tokenHash, nowIso) as { id: string; user_id: string } | undefined;

  if (!resetRow) {
    res.status(400).json({ error: 'Parola sıfırlama bağlantısı geçersiz veya süresi dolmuş.' });
    return;
  }

  const newHash = hashPassword(newPassword);
  db.prepare('UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    newHash,
    nowIso,
    resetRow.user_id
  );
  db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(nowIso, resetRow.id);
  logActivity(resetRow.user_id, 'password_reset_completed', 'profile', resetRow.user_id);

  res.json({ ok: true, message: 'Parolanız başarıyla güncellendi. Yeni parolanızla giriş yapabilirsiniz.' });
});

router.patch('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
  if (fullName.length < 3 || fullName.length > 80) {
    res.status(400).json({ error: 'Ad ve soyad 3 ile 80 karakter arasında olmalıdır.' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  // Role is intentionally NOT editable by profile updates
  db.prepare('UPDATE profiles SET full_name = ?, updated_at = ? WHERE id = ?').run(fullName, now, req.user!.id);
  logActivity(req.user!.id, 'profile_updated', 'profile', req.user!.id);

  res.json({
    user: { ...req.user!, fullName, updatedAt: now },
  });
});

export default router;
