import { Router } from 'express';
import crypto from 'node:crypto';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { getDb, logActivity } from '../services/db';
import { generateJoinCode, hashPassword } from '../utils/authCrypto';

const router = Router();

router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  if (req.user!.role === 'teacher' || req.user!.role === 'admin') {
    const rows = db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*) FROM class_memberships cm WHERE cm.class_id = c.id AND cm.status = 'active') as student_count
         FROM classes c
         WHERE c.teacher_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(req.user!.id) as Array<{
      id: string;
      name: string;
      grade_level: string;
      teacher_id: string;
      join_code: string;
      join_code_active: number;
      student_count: number;
      created_at: string;
    }>;

    res.json({
      classes: rows.map((r) => ({
        id: r.id,
        name: r.name,
        gradeLevel: r.grade_level,
        teacherId: r.teacher_id,
        joinCode: r.join_code,
        joinCodeActive: Boolean(r.join_code_active),
        studentCount: r.student_count,
        createdAt: r.created_at,
      })),
    });
    return;
  }

  const rows = db
    .prepare(
      `SELECT c.* FROM classes c
       JOIN class_memberships cm ON cm.class_id = c.id
       WHERE cm.student_id = ? AND cm.status = 'active'`
    )
    .all(req.user!.id) as Array<{
    id: string;
    name: string;
    grade_level: string;
    teacher_id: string;
    join_code: string;
    join_code_active: number;
    created_at: string;
  }>;

  res.json({
    classes: rows.map((r) => ({
      id: r.id,
      name: r.name,
      gradeLevel: r.grade_level,
      teacherId: r.teacher_id,
      joinCode: '', // Students do not receive management invite codes
      joinCodeActive: Boolean(r.join_code_active),
      createdAt: r.created_at,
    })),
  });
});

router.post('/', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const gradeLevel = typeof req.body?.gradeLevel === 'string' ? req.body.gradeLevel.trim() : '8. Sınıf';
  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Sınıf adı 2 ile 60 karakter arasında olmalıdır.' });
    return;
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const joinCode = generateJoinCode();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO classes (id, name, grade_level, teacher_id, join_code, join_code_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
  ).run(id, name, gradeLevel, req.user!.id, joinCode, now);

  logActivity(req.user!.id, 'class_created', 'class', id, { name, gradeLevel });
  res.status(201).json({
    classRoom: {
      id,
      name,
      gradeLevel,
      teacherId: req.user!.id,
      joinCode,
      joinCodeActive: true,
      studentCount: 0,
      createdAt: now,
    },
  });
});

router.post('/:classId/rotate-code', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const cls = db
    .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
    .get(req.params.classId) as { id: string; teacher_id: string } | undefined;

  if (!cls || (cls.teacher_id !== req.user!.id && req.user!.role !== 'admin')) {
    res.status(404).json({ error: 'Sınıf bulunamadı veya yetkiniz yok.' });
    return;
  }

  const newCode = generateJoinCode();
  db.prepare('UPDATE classes SET join_code = ?, join_code_active = 1 WHERE id = ?').run(newCode, cls.id);
  logActivity(req.user!.id, 'class_join_code_rotated', 'class', cls.id);
  res.json({ joinCode: newCode, joinCodeActive: true });
});

router.post('/:classId/toggle-code', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const cls = db
    .prepare('SELECT id, teacher_id, join_code_active FROM classes WHERE id = ?')
    .get(req.params.classId) as { id: string; teacher_id: string; join_code_active: number } | undefined;

  if (!cls || (cls.teacher_id !== req.user!.id && req.user!.role !== 'admin')) {
    res.status(404).json({ error: 'Sınıf bulunamadı veya yetkiniz yok.' });
    return;
  }

  const nextActive = cls.join_code_active ? 0 : 1;
  db.prepare('UPDATE classes SET join_code_active = ? WHERE id = ?').run(nextActive, cls.id);
  logActivity(req.user!.id, 'class_join_code_toggled', 'class', cls.id, { active: Boolean(nextActive) });
  res.json({ joinCodeActive: Boolean(nextActive) });
});

router.get('/students', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const classId = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';

  const rows = db
    .prepare(
      `SELECT p.id, p.full_name, p.email, p.is_active, p.is_demo, p.created_at,
              c.id as class_id, c.name as class_name, c.grade_level, cm.status as membership_status,
              (SELECT COUNT(*) FROM submissions s WHERE s.student_id = p.id AND s.submitted_at IS NOT NULL) as total_submissions,
              (SELECT AVG(COALESCE(tf.teacher_score, e.ai_score))
               FROM submissions s
               LEFT JOIN evaluations e ON e.submission_id = s.id
               LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
               WHERE s.student_id = p.id AND COALESCE(tf.teacher_score, e.ai_score) IS NOT NULL) as avg_score
       FROM class_memberships cm
       JOIN classes c ON c.id = cm.class_id
       JOIN profiles p ON p.id = cm.student_id
       WHERE c.teacher_id = ?
       ORDER BY p.full_name ASC`
    )
    .all(req.user!.id) as Array<{
    id: string;
    full_name: string;
    email: string;
    is_active: number;
    is_demo: number;
    created_at: string;
    class_id: string;
    class_name: string;
    grade_level: string;
    membership_status: string;
    total_submissions: number;
    avg_score: number | null;
  }>;

  const filtered = rows.filter((r) => {
    if (classId && r.class_id !== classId) return false;
    if (search && !r.full_name.toLowerCase().includes(search) && !r.email.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  res.json({
    students: filtered.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      isActive: Boolean(r.is_active),
      isDemo: Boolean(r.is_demo),
      classId: r.class_id,
      className: r.class_name,
      gradeLevel: r.grade_level,
      membershipStatus: r.membership_status,
      totalSubmissions: r.total_submissions,
      averageScore: r.avg_score !== null ? Math.round(r.avg_score * 10) / 10 : null,
      createdAt: r.created_at,
    })),
  });
});

router.patch('/students/:studentId/status', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const isActive = Boolean(req.body?.isActive);
  const owned = db
    .prepare(
      `SELECT cm.id FROM class_memberships cm
       JOIN classes c ON c.id = cm.class_id
       WHERE cm.student_id = ? AND c.teacher_id = ?`
    )
    .get(req.params.studentId, req.user!.id);

  if (!owned) {
    res.status(404).json({ error: 'Öğrenci sınıfınızda bulunamadı.' });
    return;
  }

  db.prepare('UPDATE profiles SET is_active = ?, updated_at = ? WHERE id = ?').run(
    isActive ? 1 : 0,
    new Date().toISOString(),
    req.params.studentId
  );
  logActivity(req.user!.id, 'student_status_changed', 'profile', req.params.studentId, { isActive });
  res.json({ ok: true, isActive });
});

router.post('/:classId/import-csv', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const csvText: string = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
  if (!csvText.trim()) {
    res.status(400).json({ error: 'CSV içeriği boş olamaz.' });
    return;
  }

  const db = getDb();
  const cls = db
    .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
    .get(req.params.classId) as { id: string; teacher_id: string } | undefined;

  if (!cls || cls.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Sınıf bulunamadı.' });
    return;
  }

  const lines: string[] = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l: string) => l.trim())
    .filter(Boolean);

  let imported = 0;
  let skipped = 0;
  const resetTokens: Array<{ fullName: string; email: string; resetToken: string }> = [];
  const now = new Date().toISOString();

  for (let i = 0; i < lines.length; i++) {
    const cols: string[] = lines[i].split(/[,;]/).map((c: string) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 2) {
      skipped++;
      continue;
    }
    const [fullName, rawEmail] = cols;
    const email = rawEmail.toLowerCase();
    // Skip header row if present
    if (i === 0 && (email === 'email' || email === 'e-posta' || email === 'eposta')) {
      continue;
    }
    if (!email.includes('@') || fullName.length < 2) {
      skipped++;
      continue;
    }

    const exists = db.prepare('SELECT id FROM profiles WHERE lower(email) = ?').get(email) as { id: string } | undefined;
    if (exists) {
      skipped++;
      continue;
    }

    const studentId = crypto.randomUUID();
    // Unusable random password until student uses the one-time activation/reset link
    const tempHash = hashPassword(crypto.randomBytes(24).toString('hex'));
    db.prepare(
      'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)'
    ).run(studentId, fullName, email, tempHash, 'student', now, now);

    db.prepare(
      'INSERT INTO class_memberships (id, class_id, student_id, joined_at, status) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), cls.id, studentId, now, 'active');

    const rawReset = crypto.randomBytes(16).toString('hex');
    const resetHash = crypto.createHash('sha256').update(rawReset).digest('hex');
    db.prepare(
      'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      studentId,
      resetHash,
      new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      now
    );

    resetTokens.push({ fullName, email, resetToken: rawReset });
    imported++;
  }

  logActivity(req.user!.id, 'students_csv_imported', 'class', cls.id, { imported, skipped });
  res.json({ imported, skipped, activationTokens: resetTokens });
});

export default router;
