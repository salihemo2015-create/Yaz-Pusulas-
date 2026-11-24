-- YazıPusulası — Supabase PostgreSQL İlk Şema ve RLS Politikaları
-- Saatler UTC olarak saklanır, arayüzde Europe/Istanbul saat diliminde gösterilir.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Kullanıcı Profilleri
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('teacher', 'student', 'admin')) DEFAULT 'student',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Sınıflar
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  grade_level TEXT,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  join_code TEXT NOT NULL UNIQUE,
  join_code_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Sınıf Üyelikleri
CREATE TABLE IF NOT EXISTS public.class_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'removed')) DEFAULT 'active',
  UNIQUE (class_id, student_id)
);

-- 4. Haftalık Ödevler
CREATE TABLE IF NOT EXISTS public.assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  extra_notes TEXT,
  writing_type TEXT NOT NULL CHECK (writing_type IN ('dusunce', 'hikaye', 'siir')),
  minimum_words INTEGER NOT NULL DEFAULT 250 CHECK (minimum_words >= 250),
  minimum_paragraphs INTEGER NOT NULL DEFAULT 3 CHECK (minimum_paragraphs >= 1),
  required_methods JSONB NOT NULL DEFAULT '["tanimlama","orneklendirme","karsilastirma","benzetme","tanik_gosterme","sayisal_veri"]'::jsonb,
  formatting_rules JSONB NOT NULL DEFAULT '{"requireTitle":true,"requireIndent":true,"marginMm":10,"durationDays":6}'::jsonb,
  rubric JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'closed', 'archived')) DEFAULT 'draft',
  ranking_visible_to_students BOOLEAN NOT NULL DEFAULT false,
  show_student_names_in_ranking BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  deadline_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Öğrenci Teslimleri
CREATE TABLE IF NOT EXISTS public.submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  plain_text TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  paragraph_count INTEGER NOT NULL DEFAULT 0,
  submission_status TEXT NOT NULL CHECK (
    submission_status IN (
      'Draft',
      'Submitted',
      'OCR Review',
      'Invalid Word Count',
      'Formatting Review',
      'Eligible',
      'Waiting for Evaluation',
      'AI Evaluated',
      'Teacher Review',
      'Published',
      'Reopened'
    )
  ) DEFAULT 'Draft',
  submitted_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  reopened_until TIMESTAMPTZ,
  ocr_status TEXT NOT NULL CHECK (ocr_status IN ('none', 'pending', 'review', 'confirmed', 'failed')) DEFAULT 'none',
  ocr_raw_text TEXT,
  ocr_confidence NUMERIC(4,3),
  formatting_status TEXT NOT NULL CHECK (formatting_status IN ('pending', 'passed', 'needs_review', 'failed')) DEFAULT 'pending',
  formatting_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);

-- 6. Teslim Fotoğrafları (Private Storage referansları)
CREATE TABLE IF NOT EXISTS public.submission_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK (page_number IN (1, 2)),
  file_path TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (submission_id, page_number)
);

-- 7. Yapay Zekâ Değerlendirmeleri
CREATE TABLE IF NOT EXISTS public.evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  anonymous_eval_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  evaluation_prompt_version TEXT NOT NULL,
  rubric_snapshot JSONB NOT NULL,
  ai_score INTEGER NOT NULL CHECK (ai_score BETWEEN 0 AND 100),
  confidence NUMERIC(4,3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  criteria_results JSONB NOT NULL,
  thinking_methods JSONB NOT NULL,
  strengths JSONB NOT NULL DEFAULT '[]'::jsonb,
  improvements JSONB NOT NULL DEFAULT '[]'::jsonb,
  overall_feedback TEXT NOT NULL,
  evaluation_status TEXT NOT NULL CHECK (evaluation_status IN ('pending', 'completed', 'failed')) DEFAULT 'completed',
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Öğretmen Değerlendirme ve Puan Onayları
CREATE TABLE IF NOT EXISTS public.teacher_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  teacher_score INTEGER CHECK (teacher_score BETWEEN 0 AND 100),
  comment TEXT NOT NULL DEFAULT '',
  approved BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Bildirimler
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL,
  link_url TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Denetim Kayıtları (Audit Logs)
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Değerlendirme Kuyruğu İşleri
CREATE TABLE IF NOT EXISTS public.evaluation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  job_status TEXT NOT NULL CHECK (
    job_status IN ('queued', 'processing', 'ocr_running', 'ai_evaluating', 'completed', 'failed')
  ) DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- İndeksler
CREATE INDEX IF NOT EXISTS idx_class_memberships_student ON public.class_memberships(student_id);
CREATE INDEX IF NOT EXISTS idx_assignments_class_status ON public.assignments(class_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_assignment ON public.submissions(assignment_id);
CREATE INDEX IF NOT EXISTS idx_submissions_student ON public.submissions(student_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_evaluation_jobs_status ON public.evaluation_jobs(job_status, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_entity ON public.activity_logs(entity_type, entity_id);

-- Güncelleme zamanı tetikleyicisi
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_touch ON public.profiles;
CREATE TRIGGER trg_profiles_touch BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_submissions_touch ON public.submissions;
CREATE TRIGGER trg_submissions_touch BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_teacher_feedback_touch ON public.teacher_feedback;
CREATE TRIGGER trg_teacher_feedback_touch BEFORE UPDATE ON public.teacher_feedback
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Row Level Security (RLS) Etkinleştirme
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluation_jobs ENABLE ROW LEVEL SECURITY;

-- Yardımcı Yetki Fonksiyonu
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Profiles RLS: Herkes kendi profilini görür; öğretmen kendi sınıfındaki öğrencileri görür; rol değiştirilemez.
CREATE POLICY "profiles_select_self_or_teacher" ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR (
      public.current_user_role() IN ('teacher', 'admin')
      AND EXISTS (
        SELECT 1 FROM public.class_memberships cm
        JOIN public.classes c ON c.id = cm.class_id
        WHERE cm.student_id = profiles.id AND c.teacher_id = auth.uid()
      )
    )
  );

CREATE POLICY "profiles_update_self_name_only" ON public.profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid() AND role = (SELECT role FROM public.profiles WHERE id = auth.uid()));

-- Classes RLS
CREATE POLICY "classes_teacher_manage" ON public.classes
  FOR ALL USING (teacher_id = auth.uid());

CREATE POLICY "classes_student_read_own" ON public.classes
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.class_memberships cm
      WHERE cm.class_id = classes.id AND cm.student_id = auth.uid() AND cm.status = 'active'
    )
  );

-- Class Memberships RLS
CREATE POLICY "memberships_student_read_own" ON public.class_memberships
  FOR SELECT USING (student_id = auth.uid());

CREATE POLICY "memberships_teacher_manage" ON public.class_memberships
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.classes c WHERE c.id = class_memberships.class_id AND c.teacher_id = auth.uid())
  );

-- Assignments RLS
CREATE POLICY "assignments_teacher_manage" ON public.assignments
  FOR ALL USING (teacher_id = auth.uid());

CREATE POLICY "assignments_student_read_published" ON public.assignments
  FOR SELECT USING (
    status IN ('published', 'closed')
    AND EXISTS (
      SELECT 1 FROM public.class_memberships cm
      WHERE cm.class_id = assignments.class_id AND cm.student_id = auth.uid() AND cm.status = 'active'
    )
  );

-- Submissions RLS: Öğrenci yalnızca kendi teslimini görür ve son teslim tarihinden önce günceller.
CREATE POLICY "submissions_student_read_own" ON public.submissions
  FOR SELECT USING (student_id = auth.uid());

CREATE POLICY "submissions_student_insert_own" ON public.submissions
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.assignments a
      JOIN public.class_memberships cm ON cm.class_id = a.class_id
      WHERE a.id = submissions.assignment_id
        AND cm.student_id = auth.uid()
        AND cm.status = 'active'
        AND a.status = 'published'
        AND now() <= a.deadline_at
    )
  );

CREATE POLICY "submissions_student_update_before_deadline" ON public.submissions
  FOR UPDATE USING (
    student_id = auth.uid()
    AND locked_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.assignments a
      WHERE a.id = submissions.assignment_id
        AND (now() <= a.deadline_at OR (submissions.reopened_until IS NOT NULL AND now() <= submissions.reopened_until))
    )
  );

CREATE POLICY "submissions_teacher_class_access" ON public.submissions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.assignments a
      WHERE a.id = submissions.assignment_id AND a.teacher_id = auth.uid()
    )
  );

-- Submission Files RLS
CREATE POLICY "files_student_own" ON public.submission_files
  FOR ALL USING (student_id = auth.uid());

CREATE POLICY "files_teacher_class" ON public.submission_files
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id = submission_files.submission_id AND a.teacher_id = auth.uid()
    )
  );

-- Evaluations & Teacher Feedback RLS
CREATE POLICY "evaluations_teacher_manage" ON public.evaluations
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id = evaluations.submission_id AND a.teacher_id = auth.uid()
    )
  );

CREATE POLICY "evaluations_student_read_published" ON public.evaluations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.submissions s
      JOIN public.teacher_feedback tf ON tf.submission_id = s.id
      WHERE s.id = evaluations.submission_id
        AND s.student_id = auth.uid()
        AND tf.published_at IS NOT NULL
    )
  );

CREATE POLICY "feedback_teacher_manage" ON public.teacher_feedback
  FOR ALL USING (teacher_id = auth.uid());

CREATE POLICY "feedback_student_read_published" ON public.teacher_feedback
  FOR SELECT USING (
    published_at IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.id = teacher_feedback.submission_id AND s.student_id = auth.uid()
    )
  );

-- Notifications RLS
CREATE POLICY "notifications_own" ON public.notifications
  FOR ALL USING (user_id = auth.uid());

-- Activity Logs & Evaluation Jobs (Yalnızca öğretmen ve admin görebilir)
CREATE POLICY "activity_logs_teacher_read" ON public.activity_logs
  FOR SELECT USING (public.current_user_role() IN ('teacher', 'admin'));

CREATE POLICY "evaluation_jobs_teacher_manage" ON public.evaluation_jobs
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id = evaluation_jobs.submission_id AND a.teacher_id = auth.uid()
    )
  );

-- Private Storage Bucket (submission-files)
INSERT INTO storage.buckets (id, name, public)
VALUES ('submission-files', 'submission-files', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "storage_student_upload_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'submission-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "storage_student_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'submission-files' AND (storage.foldername(name))[1] = auth.uid()::text);
