import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  ALL_THINKING_METHOD_KEYS,
  calculateDeadlineIso,
  countParagraphsOrStanzas,
  countTurkishWords,
  DEFAULT_RUBRICS,
} from '../../src/shared/validation';
import { generateJoinCode, hashPassword } from '../utils/authCrypto';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'yazipusulasi.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('teacher', 'student', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      teacher_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      join_code TEXT NOT NULL UNIQUE,
      join_code_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS class_memberships (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'removed')) DEFAULT 'active',
      UNIQUE(class_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      extra_notes TEXT NOT NULL DEFAULT '',
      writing_type TEXT NOT NULL CHECK (writing_type IN ('dusunce', 'hikaye', 'siir')),
      minimum_words INTEGER NOT NULL DEFAULT 250,
      minimum_paragraphs INTEGER NOT NULL DEFAULT 3,
      required_methods TEXT NOT NULL,
      formatting_rules TEXT NOT NULL,
      rubric TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'closed', 'archived')) DEFAULT 'draft',
      ranking_visible_to_students INTEGER NOT NULL DEFAULT 0,
      show_student_names_in_ranking INTEGER NOT NULL DEFAULT 0,
      published_at TEXT,
      deadline_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      content_json TEXT NOT NULL DEFAULT '{}',
      plain_text TEXT NOT NULL DEFAULT '',
      word_count INTEGER NOT NULL DEFAULT 0,
      paragraph_count INTEGER NOT NULL DEFAULT 0,
      submission_status TEXT NOT NULL DEFAULT 'Draft',
      submitted_at TEXT,
      locked_at TEXT,
      reopened_until TEXT,
      ocr_status TEXT NOT NULL DEFAULT 'none',
      ocr_raw_text TEXT,
      ocr_confidence REAL,
      formatting_status TEXT NOT NULL DEFAULT 'pending',
      formatting_notes TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(assignment_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS submission_files (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL CHECK (page_number IN (1, 2)),
      file_path TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(submission_id, page_number)
    );

    CREATE TABLE IF NOT EXISTS evaluations (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      anonymous_eval_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      evaluation_prompt_version TEXT NOT NULL,
      rubric_snapshot TEXT NOT NULL,
      ai_score INTEGER NOT NULL,
      confidence REAL NOT NULL,
      criteria_results TEXT NOT NULL,
      thinking_methods TEXT NOT NULL,
      strengths TEXT NOT NULL,
      improvements TEXT NOT NULL,
      overall_feedback TEXT NOT NULL,
      evaluation_status TEXT NOT NULL DEFAULT 'completed',
      evaluated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teacher_feedback (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      teacher_score INTEGER,
      comment TEXT NOT NULL DEFAULT '',
      approved INTEGER NOT NULL DEFAULT 0,
      published_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL,
      link_url TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evaluation_jobs (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      job_status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      started_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_submissions_assignment ON submissions(assignment_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_student ON submissions(student_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_eval_jobs_status ON evaluation_jobs(job_status, created_at);
  `);
}

export function logActivity(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {}
) {
  const db = getDb();
  db.prepare(
    'INSERT INTO activity_logs (id, actor_id, action, entity_type, entity_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    actorId,
    action,
    entityType,
    entityId,
    JSON.stringify(metadata),
    new Date().toISOString()
  );
}

export function createNotification(
  userId: string,
  title: string,
  message: string,
  type: string,
  linkUrl: string | null = null
) {
  const db = getDb();
  db.prepare(
    'INSERT INTO notifications (id, user_id, title, message, type, link_url, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
  ).run(crypto.randomUUID(), userId, title, message, type, linkUrl, new Date().toISOString());
}

export function isTeacherBootstrapped(): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) as cnt FROM profiles WHERE role IN ('teacher', 'admin') AND is_demo = 0")
    .get() as { cnt: number };
  return row.cnt > 0;
}

/**
 * Populates an explicitly marked Demo Classroom ("DEMO MODU") for evaluation & preview.
 * Demo accounts use is_demo = 1 and never leak real user data.
 */
export function ensureDemoWorkspace(): { teacherId: string; studentId: string; classId: string; joinCode: string } {
  const db = getDb();
  const existingTeacher = db
    .prepare("SELECT id FROM profiles WHERE email = 'ahmet.demo@yazipusulasi.edu.tr' AND is_demo = 1")
    .get() as { id: string } | undefined;

  const existingStudent = db
    .prepare("SELECT id FROM profiles WHERE email = 'elif.demo@yazipusulasi.edu.tr' AND is_demo = 1")
    .get() as { id: string } | undefined;

  const existingClass = db
    .prepare("SELECT id, join_code FROM classes WHERE name = '8-A Türkçe (Demo Sınıfı)'")
    .get() as { id: string; join_code: string } | undefined;

  if (existingTeacher && existingStudent && existingClass) {
    return {
      teacherId: existingTeacher.id,
      studentId: existingStudent.id,
      classId: existingClass.id,
      joinCode: existingClass.join_code,
    };
  }

  const now = new Date().toISOString();
  const teacherId = existingTeacher?.id ?? crypto.randomUUID();
  const studentId = existingStudent?.id ?? crypto.randomUUID();
  const student2Id = crypto.randomUUID();
  const student3Id = crypto.randomUUID();
  const classId = existingClass?.id ?? crypto.randomUUID();
  const joinCode = existingClass?.join_code ?? generateJoinCode();

  // Demo accounts have unusable random password hashes because demo sign-in goes through /api/auth/demo-login
  const demoRandomPass = () => hashPassword(crypto.randomBytes(24).toString('hex'));

  if (!existingTeacher) {
    db.prepare(
      'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)'
    ).run(teacherId, 'Ahmet Hoca (Demo)', 'ahmet.demo@yazipusulasi.edu.tr', demoRandomPass(), 'teacher', now, now);
  }

  if (!existingStudent) {
    db.prepare(
      'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)'
    ).run(studentId, 'Elif Yılmaz (Demo)', 'elif.demo@yazipusulasi.edu.tr', demoRandomPass(), 'student', now, now);

    db.prepare(
      'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)'
    ).run(student2Id, 'Kerem Demir (Demo)', 'kerem.demo@yazipusulasi.edu.tr', demoRandomPass(), 'student', now, now);

    db.prepare(
      'INSERT INTO profiles (id, full_name, email, password_hash, role, is_active, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)'
    ).run(student3Id, 'Zeynep Kaya (Demo)', 'zeynep.demo@yazipusulasi.edu.tr', demoRandomPass(), 'student', now, now);
  }

  if (!existingClass) {
    db.prepare(
      'INSERT INTO classes (id, name, grade_level, teacher_id, join_code, join_code_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
    ).run(classId, '8-A Türkçe (Demo Sınıfı)', '8. Sınıf', teacherId, joinCode, now);

    for (const sid of [studentId, student2Id, student3Id]) {
      db.prepare(
        'INSERT OR IGNORE INTO class_memberships (id, class_id, student_id, joined_at, status) VALUES (?, ?, ?, ?, ?)'
      ).run(crypto.randomUUID(), classId, sid, now, 'active');
    }
  }

  // Seed 2 realistic weekly assignments (1 closed & evaluated from last week, 1 active this week with 6-day countdown)
  const pastAssignmentId = crypto.randomUUID();
  const activeAssignmentId = crypto.randomUUID();
  const pastPublishedAt = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString();
  const pastDeadlineAt = calculateDeadlineIso(pastPublishedAt, 6);
  const activePublishedAt = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
  const activeDeadlineAt = calculateDeadlineIso(activePublishedAt, 6);

  const formattingRules = JSON.stringify({ requireTitle: true, requireIndent: true, marginMm: 10, durationDays: 6 });

  db.prepare(
    `INSERT INTO assignments (id, class_id, teacher_id, title, description, extra_notes, writing_type, minimum_words, minimum_paragraphs, required_methods, formatting_rules, rubric, status, ranking_visible_to_students, show_student_names_in_ranking, published_at, deadline_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 250, 3, ?, ?, ?, 'closed', 1, 0, ?, ?, ?)`
  ).run(
    pastAssignmentId,
    classId,
    teacherId,
    'Dijital Çağda Kitap Okumanın Değeri',
    'Ekranların yaşamımızın merkezine yerleştiği günümüzde basılı kitap okumanın zihinsel ve duygusal etkilerini altı düşünceyi geliştirme yolunu kullanarak tartışınız.',
    'En az 250 kelime ve 3 paragraf şartına dikkat ediniz.',
    'dusunce',
    JSON.stringify(ALL_THINKING_METHOD_KEYS),
    formattingRules,
    JSON.stringify(DEFAULT_RUBRICS.dusunce),
    pastPublishedAt,
    pastDeadlineAt,
    pastPublishedAt
  );

  db.prepare(
    `INSERT INTO assignments (id, class_id, teacher_id, title, description, extra_notes, writing_type, minimum_words, minimum_paragraphs, required_methods, formatting_rules, rubric, status, ranking_visible_to_students, show_student_names_in_ranking, published_at, deadline_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 250, 3, ?, ?, ?, 'published', 0, 0, ?, ?, ?)`
  ).run(
    activeAssignmentId,
    classId,
    teacherId,
    'Zamanın İzinde: Eski Bir Saatçinin Dükkânı',
    'Mahallenin köşesinde yıllardır zamana direnen bir saat ustasının dükkânında geçen bir günü hikâye türünde kurgulayınız. Anlatımınızda düşünceyi geliştirme yollarından ustalıkla yararlanınız.',
    'Olay örgüsü, karakter ve mekân betimlemelerine özen gösteriniz.',
    'hikaye',
    JSON.stringify(ALL_THINKING_METHOD_KEYS),
    formattingRules,
    JSON.stringify(DEFAULT_RUBRICS.hikaye),
    activePublishedAt,
    activeDeadlineAt,
    activePublishedAt
  );

  // Sample evaluated submission for Elif in pastAssignmentId so student progress/history charts render real DB rows
  const sampleEssay = [
    'Okumak, insan zihninin kendi sınırlarını aşarak başka çağlara ve düşüncelere uzanmasını sağlayan en köklü öğrenme eylemidir. Dijital çağda bilgiye saniyeler içinde ulaşabilsek de derinlemesine düşünme becerisi hâlâ sabırlı bir okuma alışkanlığına bağlıdır. Kısa ekran bildirimleri dikkatimizi dağıtırken kitap sayfaları bize durup düşünme alanı açar.',
    'Örneğin bir romanı okurken yalnızca olayları izlemeyiz; kahramanın ikilemlerini kendi iç dünyamızda tartarak empati kurmayı öğreniriz. Basılı kitaplar ile kısa sosyal medya içeriklerini karşılaştırdığımızda aradaki fark açıkça görülür: ekran metinleri hızlı tüketilir ve çabuk unutulur, kitaplar ise zihinde kalıcı izler bırakır. Bir kitaplık, tıpkı sessiz bir pusula gibi okuyucusuna karmaşık bilgi denizinde yön gösterir.',
    'Nitekim ünlü Türk düşünürü Cemil Meriç de kitapların insanı zamandan bağımsız bir düşünce sofrasına davet ettiğini vurgular. Yapılan okuma araştırmalarına göre düzenli kitap okuyan öğrencilerin kelime hazinesi yüzde kırk oranında genişlemekte, günde yalnızca yirmi sayfa okuyan bir genç yılda yaklaşık yirmi beş kitap bitirebilmektedir. Sonuç olarak teknolojiyi reddetmeden fakat kitabın derinliğini de kaybetmeden okumaya zaman ayırmak, düşünen bireyler olmamızın en sağlam yoludur.'
  ].join('\n\n');

  const sampleSubmissionId = crypto.randomUUID();
  const sampleWords = countTurkishWords(sampleEssay);
  const sampleParas = countParagraphsOrStanzas(sampleEssay, 'dusunce');

  db.prepare(
    `INSERT INTO submissions (id, assignment_id, student_id, title, content_json, plain_text, word_count, paragraph_count, submission_status, submitted_at, locked_at, ocr_status, formatting_status, formatting_notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Published', ?, ?, 'none', 'passed', '[]', ?, ?)`
  ).run(
    sampleSubmissionId,
    pastAssignmentId,
    studentId,
    'Sessiz Pusulamız: Kitaplar',
    JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: sampleEssay }] }] }),
    sampleEssay,
    sampleWords,
    sampleParas,
    pastPublishedAt,
    pastDeadlineAt,
    pastPublishedAt,
    pastDeadlineAt
  );

  // Sample evaluation & teacher approval in DB for past week
  const sampleCriteria = [
    { name: 'Konuya uygunluk', score: 19, maxScore: 20, reason: 'Dijital çağ ve kitap ilişkisi baştan sona tutarlı işlenmiş.', evidence: 'Dijital çağda bilgiye saniyeler içinde ulaşabilsek de derinlemesine düşünme becerisi hâlâ sabırlı bir okuma alışkanlığına bağlıdır.' },
    { name: 'Düşünceyi geliştirme yolları', score: 23, maxScore: 25, reason: 'Altı yöntemin tamamı metin dokusuna doğal biçimde yerleştirilmiş.', evidence: 'ünlü Türk düşünürü Cemil Meriç de kitapların insanı zamandan bağımsız bir düşünce sofrasına davet ettiğini vurgular.' },
    { name: 'Anlatım ve akıcılık', score: 18, maxScore: 20, reason: 'Dil bilgisi ve noktalama kurallarına özen gösterilmiş.', evidence: 'Sonuç olarak teknolojiyi reddetmeden fakat kitabın derinliğini de kaybetmeden okumaya zaman ayırmak...' },
    { name: 'Özgünlük', score: 17, maxScore: 20, reason: 'Pusula benzetmesi yazıya özgün bir ifade gücü katmış.', evidence: 'Bir kitaplık, tıpkı sessiz bir pusula gibi okuyucusuna karmaşık bilgi denizinde yön gösterir.' },
    { name: 'Paragraf düzeni ve bütünlük', score: 14, maxScore: 15, reason: 'Üç paragraf giriş-gelişme-sonuç dengesini koruyor.', evidence: 'Örneğin bir romanı okurken yalnızca olayları izlemeyiz...' },
  ];

  const sampleMethods = [
    { name: 'Tanımlama', found: true, quality: 'good', evidence: 'Okumak, insan zihninin kendi sınırlarını aşarak başka çağlara ve düşüncelere uzanmasını sağlayan en köklü öğrenme eylemidir.', explanation: 'Okuma kavramı belirgin özellikleriyle tanımlanmıştır.', confidence: 0.96 },
    { name: 'Örneklendirme', found: true, quality: 'good', evidence: 'Örneğin bir romanı okurken yalnızca olayları izlemeyiz; kahramanın ikilemlerini kendi iç dünyamızda tartarak empati kurmayı öğreniriz.', explanation: 'Roman okuma örneği ile düşünce somutlaştırılmıştır.', confidence: 0.94 },
    { name: 'Karşılaştırma', found: true, quality: 'good', evidence: 'Basılı kitaplar ile kısa sosyal medya içeriklerini karşılaştırdığımızda aradaki fark açıkça görülür', explanation: 'Basılı kitaplar ve sosyal medya içerikleri kalıcılık yönünden kıyaslanmıştır.', confidence: 0.95 },
    { name: 'Benzetme', found: true, quality: 'good', evidence: 'Bir kitaplık, tıpkı sessiz bir pusula gibi okuyucusuna karmaşık bilgi denizinde yön gösterir.', explanation: 'Kitaplık, sessiz bir pusulaya benzetilmiştir.', confidence: 0.95 },
    { name: 'Tanık Gösterme', found: true, quality: 'good', evidence: 'Nitekim ünlü Türk düşünürü Cemil Meriç de kitapların insanı zamandan bağımsız bir düşünce sofrasına davet ettiğini vurgular.', explanation: 'Cemil Meriç düşünceyi desteklemek için tanık gösterilmiştir.', confidence: 0.92 },
    { name: 'Sayısal Verilerden Yararlanma', found: true, quality: 'good', evidence: 'kelime hazinesi yüzde kırk oranında genişlemekte, günde yalnızca yirmi sayfa okuyan bir genç yılda yaklaşık yirmi beş kitap bitirebilmektedir.', explanation: 'Yüzdelik ve yıllık kitap sayılarıyla anlatım desteklenmiştir.', confidence: 0.93 },
  ];

  db.prepare(
    `INSERT INTO evaluations (id, submission_id, anonymous_eval_id, model_id, evaluation_prompt_version, rubric_snapshot, ai_score, confidence, criteria_results, thinking_methods, strengths, improvements, overall_feedback, evaluation_status, evaluated_at)
     VALUES (?, ?, ?, 'demo-rubric-snapshot', 'v1.0', ?, 91, 0.94, ?, ?, ?, ?, ?, 'completed', ?)`
  ).run(
    crypto.randomUUID(),
    sampleSubmissionId,
    'anon-demo-01',
    JSON.stringify(DEFAULT_RUBRICS.dusunce),
    JSON.stringify(sampleCriteria),
    JSON.stringify(sampleMethods),
    JSON.stringify(['Altı düşünceyi geliştirme yolu da metin bütünlüğünü bozmadan kullanılmış.', 'Paragraf geçişleri tutarlı ve akıcı.']),
    JSON.stringify(['Cemil Meriç’ten doğrudan tırnak içinde kısa bir cümle alıntılanarak tanık gösterme daha da güçlendirilebilir.']),
    'Örnek niteliğinde dengeli, savını örnekler ve sayısal verilerle destekleyen güçlü bir düşünce yazısı.',
    pastDeadlineAt
  );

  db.prepare(
    `INSERT INTO teacher_feedback (id, submission_id, teacher_id, teacher_score, comment, approved, published_at, updated_at)
     VALUES (?, ?, ?, 92, ?, 1, ?, ?)`
  ).run(
    crypto.randomUUID(),
    sampleSubmissionId,
    teacherId,
    'Harika bir çalışma Elif. Paragraf akışın ve pusula benzetmen çok başarılı; yalnızca tanık göstermede doğrudan alıntı tırnağı kullanmayı unutma.',
    pastDeadlineAt,
    pastDeadlineAt
  );

  createNotification(
    studentId,
    'Yeni Haftalık Ödev Yayınlandı',
    'Ahmet Hoca (Demo) "Zamanın İzinde: Eski Bir Saatçinin Dükkânı" ödevini yayınladı. Teslim için 6 gün süreniz başladı.',
    'assignment_published',
    `/ogrenci/odevler/${activeAssignmentId}`
  );

  return { teacherId, studentId, classId, joinCode };
}
