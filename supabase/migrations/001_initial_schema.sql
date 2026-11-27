-- YazıPusulası — Tam Supabase PostgreSQL Şeması, RLS Politikaları, RPC Fonksiyonları ve Private Storage
-- Tüm saatler UTC olarak saklanır, arayüzde Europe/Istanbul saat diliminde gösterilir.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Kullanıcı Profilleri (Supabase Auth ile birebir ilişkili)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email TEXT NOT NULL UNIQUE,
  student_number TEXT,
  grade_level TEXT,
  role TEXT NOT NULL CHECK (role IN ('teacher', 'student', 'admin')) DEFAULT 'student',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS student_number TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS grade_level TEXT;
CREATE INDEX IF NOT EXISTS idx_profiles_student_number ON public.profiles(student_number);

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
  extra_notes TEXT NOT NULL DEFAULT '',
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

-- 7. Yapay Zekâ Değerlendirmeleri (Her teslim için tek aktif değerlendirme veya yeniden denemede güncelleme)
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

-- 11. Kalıcı Değerlendirme Kuyruğu İşleri (Dağıtık kilitleme & idempotency)
CREATE TABLE IF NOT EXISTS public.evaluation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL UNIQUE REFERENCES public.submissions(id) ON DELETE CASCADE,
  job_status TEXT NOT NULL CHECK (
    job_status IN ('queued', 'waiting_consent', 'processing', 'ocr_running', 'ai_evaluating', 'completed', 'failed')
  ) DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  locked_by TEXT,
  locked_at TIMESTAMPTZ,
  next_retry_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.evaluation_jobs ADD COLUMN IF NOT EXISTS locked_by TEXT;
ALTER TABLE public.evaluation_jobs ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
ALTER TABLE public.evaluation_jobs ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'evaluation_jobs_job_status_check'
  ) THEN
    ALTER TABLE public.evaluation_jobs DROP CONSTRAINT evaluation_jobs_job_status_check;
  END IF;
  ALTER TABLE public.evaluation_jobs ADD CONSTRAINT evaluation_jobs_job_status_check
    CHECK (job_status IN ('queued', 'waiting_consent', 'processing', 'ocr_running', 'ai_evaluating', 'completed', 'failed'));
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'evaluation_jobs_submission_id_key'
  ) THEN
    ALTER TABLE public.evaluation_jobs ADD CONSTRAINT evaluation_jobs_submission_id_key UNIQUE (submission_id);
  END IF;
EXCEPTION WHEN others THEN
  NULL;
END $$;

-- İndeksler
CREATE INDEX IF NOT EXISTS idx_class_memberships_student ON public.class_memberships(student_id);
CREATE INDEX IF NOT EXISTS idx_assignments_class_status ON public.assignments(class_id, status);
CREATE INDEX IF NOT EXISTS idx_assignments_deadline ON public.assignments(status, deadline_at);
CREATE INDEX IF NOT EXISTS idx_submissions_assignment ON public.submissions(assignment_id);
CREATE INDEX IF NOT EXISTS idx_submissions_student ON public.submissions(student_id);
CREATE INDEX IF NOT EXISTS idx_evaluations_submission ON public.evaluations(submission_id, evaluated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_evaluation_jobs_status ON public.evaluation_jobs(job_status, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_entity ON public.activity_logs(entity_type, entity_id);

-- Tetikleyiciler: updated_at ve rol/sahiplik koruma
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.protect_profile_immutable_fields()
RETURNS TRIGGER AS $$
BEGIN
  -- Yalnızca service_role (auth.uid() IS NULL) rol veya aktiflik değiştirebilir
  IF auth.uid() IS NOT NULL THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Kullanıcı rolü doğrudan değiştirilemez.';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active AND public.current_user_role() NOT IN ('teacher', 'admin') THEN
      RAISE EXCEPTION 'Hesap durumu yalnızca öğretmen tarafından değiştirilebilir.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.protect_class_ownership()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
    RAISE EXCEPTION 'Sınıf sahipliği değiştirilemez.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_touch ON public.profiles;
CREATE TRIGGER trg_profiles_touch BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_protect_role ON public.profiles;
CREATE TRIGGER trg_profiles_protect_role BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_immutable_fields();

DROP TRIGGER IF EXISTS trg_classes_protect_owner ON public.classes;
CREATE TRIGGER trg_classes_protect_owner BEFORE UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.protect_class_ownership();

DROP TRIGGER IF EXISTS trg_submissions_touch ON public.submissions;
CREATE TRIGGER trg_submissions_touch BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_teacher_feedback_touch ON public.teacher_feedback;
CREATE TRIGGER trg_teacher_feedback_touch BEFORE UPDATE ON public.teacher_feedback
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Yardımcı Yetki Fonksiyonları
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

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

-- Eski politikaları temizleyip yeniden oluştur (idempotent)
DROP POLICY IF EXISTS "profiles_select_self_or_teacher" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_self_name_only" ON public.profiles;
DROP POLICY IF EXISTS "classes_teacher_manage" ON public.classes;
DROP POLICY IF EXISTS "classes_student_read_own" ON public.classes;
DROP POLICY IF EXISTS "memberships_student_read_own" ON public.class_memberships;
DROP POLICY IF EXISTS "memberships_teacher_manage" ON public.class_memberships;
DROP POLICY IF EXISTS "assignments_teacher_manage" ON public.assignments;
DROP POLICY IF EXISTS "assignments_student_read_published" ON public.assignments;
DROP POLICY IF EXISTS "submissions_student_read_own" ON public.submissions;
DROP POLICY IF EXISTS "submissions_student_insert_own" ON public.submissions;
DROP POLICY IF EXISTS "submissions_student_update_before_deadline" ON public.submissions;
DROP POLICY IF EXISTS "submissions_teacher_class_access" ON public.submissions;
DROP POLICY IF EXISTS "files_student_own" ON public.submission_files;
DROP POLICY IF EXISTS "files_teacher_class" ON public.submission_files;
DROP POLICY IF EXISTS "evaluations_teacher_manage" ON public.evaluations;
DROP POLICY IF EXISTS "evaluations_student_read_published" ON public.evaluations;
DROP POLICY IF EXISTS "feedback_teacher_manage" ON public.teacher_feedback;
DROP POLICY IF EXISTS "feedback_student_read_published" ON public.teacher_feedback;
DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
DROP POLICY IF EXISTS "activity_logs_teacher_read" ON public.activity_logs;
DROP POLICY IF EXISTS "evaluation_jobs_teacher_manage" ON public.evaluation_jobs;

-- Profiles RLS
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
  WITH CHECK (id = auth.uid() AND role = public.current_user_role());

-- Classes RLS
CREATE POLICY "classes_teacher_manage" ON public.classes
  FOR ALL
  USING (teacher_id = auth.uid() AND public.current_user_role() IN ('teacher', 'admin'))
  WITH CHECK (teacher_id = auth.uid() AND public.current_user_role() IN ('teacher', 'admin'));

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
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.classes c WHERE c.id = class_memberships.class_id AND c.teacher_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.classes c WHERE c.id = class_memberships.class_id AND c.teacher_id = auth.uid())
  );

-- Assignments RLS
CREATE POLICY "assignments_teacher_manage" ON public.assignments
  FOR ALL
  USING (teacher_id = auth.uid() AND public.current_user_role() IN ('teacher', 'admin'))
  WITH CHECK (
    teacher_id = auth.uid()
    AND public.current_user_role() IN ('teacher', 'admin')
    AND EXISTS (SELECT 1 FROM public.classes c WHERE c.id = assignments.class_id AND c.teacher_id = auth.uid())
  );

CREATE POLICY "assignments_student_read_published" ON public.assignments
  FOR SELECT USING (
    status IN ('published', 'closed')
    AND EXISTS (
      SELECT 1 FROM public.class_memberships cm
      WHERE cm.class_id = assignments.class_id AND cm.student_id = auth.uid() AND cm.status = 'active'
    )
  );

-- Submissions RLS
CREATE POLICY "submissions_student_read_own" ON public.submissions
  FOR SELECT USING (student_id = auth.uid());

CREATE POLICY "submissions_student_insert_own" ON public.submissions
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND locked_at IS NULL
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
  )
  WITH CHECK (student_id = auth.uid());

CREATE POLICY "submissions_teacher_class_access" ON public.submissions
  FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.assignments a WHERE a.id = submissions.assignment_id AND a.teacher_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.assignments a WHERE a.id = submissions.assignment_id AND a.teacher_id = auth.uid())
  );

-- Submission Files RLS
CREATE POLICY "files_student_own" ON public.submission_files
  FOR ALL USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid());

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
  FOR ALL
  USING (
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
  FOR ALL
  USING (teacher_id = auth.uid())
  WITH CHECK (
    teacher_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id = teacher_feedback.submission_id AND a.teacher_id = auth.uid()
    )
  );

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
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Activity Logs & Evaluation Jobs RLS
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

-- =========================================================================
-- GÜVENLİ POSTGRESQL RPC FONKSİYONLARI
-- =========================================================================

-- RPC 1: Davet kodu ile sınıfa katılım (öğrenci classes tablosundaki diğer sınıfları sorgulayamadan katılır)
CREATE OR REPLACE FUNCTION public.join_class_with_code(p_join_code TEXT)
RETURNS TABLE(class_id UUID, class_name TEXT, grade_level TEXT, teacher_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_cls RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT c.id, c.name, c.grade_level, c.teacher_id, c.join_code_active
  INTO v_cls
  FROM public.classes c
  WHERE upper(c.join_code) = upper(trim(p_join_code));

  IF NOT FOUND OR NOT v_cls.join_code_active THEN
    RAISE EXCEPTION 'Geçersiz veya devre dışı bırakılmış sınıf davet kodu.';
  END IF;

  INSERT INTO public.class_memberships (class_id, student_id, status)
  VALUES (v_cls.id, v_uid, 'active')
  ON CONFLICT ON CONSTRAINT class_memberships_class_id_student_id_key
  DO UPDATE SET status = 'active';

  RETURN QUERY SELECT v_cls.id, v_cls.name, v_cls.grade_level, v_cls.teacher_id;
END;
$$;

-- RPC 2: Süresi dolan 6 günlük ödevleri atomik olarak kapatır, kilitler ve uygun teslimleri kuyruğa ekler
CREATE OR REPLACE FUNCTION public.lock_expired_assignments()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_closed_count INTEGER := 0;
  v_assignment RECORD;
  v_sub RECORD;
  v_eligible BOOLEAN;
  v_next_status TEXT;
BEGIN
  FOR v_assignment IN
    SELECT id, title, minimum_words, minimum_paragraphs
    FROM public.assignments
    WHERE status = 'published' AND deadline_at IS NOT NULL AND deadline_at <= v_now
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.assignments SET status = 'closed' WHERE id = v_assignment.id;
    v_closed_count := v_closed_count + 1;

    FOR v_sub IN
      SELECT id, title, word_count, paragraph_count, ocr_status, ocr_confidence, locked_at, reopened_until
      FROM public.submissions
      WHERE assignment_id = v_assignment.id
    LOOP
      IF v_sub.locked_at IS NOT NULL THEN
        CONTINUE;
      END IF;
      IF v_sub.reopened_until IS NOT NULL AND v_sub.reopened_until > v_now THEN
        CONTINUE;
      END IF;

      v_eligible :=
        char_length(trim(coalesce(v_sub.title, ''))) >= 2
        AND v_sub.word_count >= GREATEST(250, v_assignment.minimum_words)
        AND v_sub.paragraph_count >= v_assignment.minimum_paragraphs
        AND (v_sub.ocr_status IN ('none', 'confirmed'))
        AND (v_sub.ocr_confidence IS NULL OR v_sub.ocr_confidence >= 0.7);

      IF v_eligible THEN
        v_next_status := 'Waiting for Evaluation';
      ELSIF v_sub.word_count < GREATEST(250, v_assignment.minimum_words) THEN
        v_next_status := 'Invalid Word Count';
      ELSE
        v_next_status := 'Formatting Review';
      END IF;

      UPDATE public.submissions
      SET locked_at = v_now,
          submission_status = v_next_status
      WHERE id = v_sub.id;

      IF v_eligible THEN
        INSERT INTO public.evaluation_jobs (submission_id, job_status, attempts)
        VALUES (v_sub.id, 'queued', 0)
        ON CONFLICT (submission_id) DO NOTHING;
      END IF;
    END LOOP;

    INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (NULL, 'assignment_deadline_closed', 'assignment', v_assignment.id::text, jsonb_build_object('title', v_assignment.title, 'closedAt', v_now));
  END LOOP;

  RETURN v_closed_count;
END;
$$;

-- RPC 3: İki sunucunun veya Edge Function'ın aynı işi çalıştırmasını engelleyen atomik iş alma (SKIP LOCKED)
CREATE OR REPLACE FUNCTION public.claim_next_evaluation_job(
  p_worker_id TEXT,
  p_lease_seconds INTEGER DEFAULT 180
)
RETURNS TABLE(
  job_id UUID,
  submission_id UUID,
  attempts INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_job RECORD;
BEGIN
  SELECT ej.id, ej.submission_id, ej.attempts
  INTO v_job
  FROM public.evaluation_jobs ej
  WHERE (
    ej.job_status = 'queued'
    AND (ej.next_retry_at IS NULL OR ej.next_retry_at <= v_now)
  ) OR (
    ej.job_status IN ('processing', 'ai_evaluating')
    AND ej.locked_at IS NOT NULL
    AND ej.locked_at < (v_now - make_interval(secs => p_lease_seconds))
  )
  ORDER BY ej.created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.evaluation_jobs
  SET job_status = 'processing',
      attempts = attempts + 1,
      locked_by = p_worker_id,
      locked_at = v_now,
      started_at = coalesce(started_at, v_now),
      last_error = NULL
  WHERE id = v_job.id;

  RETURN QUERY SELECT v_job.id, v_job.submission_id, v_job.attempts + 1;
END;
$$;

-- RPC 4: AI veri işleme izni açıldığında waiting_consent işlerini queued durumuna alır
CREATE OR REPLACE FUNCTION public.release_waiting_consent_jobs()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.evaluation_jobs
  SET job_status = 'queued',
      locked_by = NULL,
      locked_at = NULL,
      last_error = NULL
  WHERE job_status = 'waiting_consent';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- =========================================================================
-- PRIVATE STORAGE BUCKET VE ÖĞRETMEN/ÖĞRENCİ POLİTİKALARI
-- =========================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('submission-files', 'submission-files', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "storage_student_upload_own" ON storage.objects;
DROP POLICY IF EXISTS "storage_student_read_own" ON storage.objects;
DROP POLICY IF EXISTS "storage_teacher_read_class_files" ON storage.objects;

CREATE POLICY "storage_student_upload_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'submission-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "storage_student_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'submission-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "storage_teacher_read_class_files" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'submission-files'
    AND EXISTS (
      SELECT 1
      FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id::text = (storage.foldername(name))[2]
        AND s.student_id::text = (storage.foldername(name))[1]
        AND a.teacher_id = auth.uid()
    )
  );

-- PostgREST şema önbelleğini hemen yenile
NOTIFY pgrst, 'reload schema';

