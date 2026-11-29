-- YazıPusulası — 004: Sabit 6-A/6-B/6-C Sınıfları, Web Push Abonelikleri, Kişisel Tercihler, Bütünlük Kilidi & RLS Sertleştirme
-- İdempotenttir; birden fazla kez güvenle çalıştırılabilir.

-- 1. Sınıflar tablosu: kayıt duraklatma alanı ve yalnızca 6-A, 6-B, 6-C sınıf kısıtlaması
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS registrations_paused BOOLEAN NOT NULL DEFAULT false;

-- Mevcut eski sınıf adları varsa (ör. 8-A, 7-A vb.) veri kaybı olmadan 6-A/6-B/6-C sınıflarına taşı/dönüştür
DO $$
DECLARE
  v_cls RECORD;
  v_target_name TEXT;
  v_existing_id UUID;
  v_idx INTEGER := 0;
  v_fixed_names TEXT[] := ARRAY['6-A', '6-B', '6-C'];
BEGIN
  -- Önce mevcut geçerli olmayan sınıf constraint'ini kaldır (varsa)
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'classes_name_fixed_check') THEN
    ALTER TABLE public.classes DROP CONSTRAINT classes_name_fixed_check;
  END IF;

  -- Geçici olarak grade_level değerini 6. Sınıf yap
  UPDATE public.classes SET grade_level = '6. Sınıf' WHERE grade_level IS DISTINCT FROM '6. Sınıf';

  FOR v_cls IN
    SELECT id, teacher_id, name
    FROM public.classes
    WHERE upper(trim(name)) NOT IN ('6-A', '6-B', '6-C')
    ORDER BY created_at ASC
  LOOP
    v_idx := (v_idx % 3) + 1;
    v_target_name := v_fixed_names[v_idx];

    SELECT id INTO v_existing_id
    FROM public.classes
    WHERE teacher_id = v_cls.teacher_id AND name = v_target_name AND id <> v_cls.id
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      -- Üyelikleri çakışma olmadan hedef sınıfa taşı
      INSERT INTO public.class_memberships (class_id, student_id, status, joined_at)
      SELECT v_existing_id, cm.student_id, cm.status, cm.joined_at
      FROM public.class_memberships cm
      WHERE cm.class_id = v_cls.id
      ON CONFLICT (class_id, student_id) DO NOTHING;

      -- Ödevleri hedef sınıfa taşı
      UPDATE public.assignments SET class_id = v_existing_id WHERE class_id = v_cls.id;

      DELETE FROM public.classes WHERE id = v_cls.id;
    ELSE
      UPDATE public.classes
      SET name = v_target_name,
          grade_level = '6. Sınıf'
      WHERE id = v_cls.id;
    END IF;
  END LOOP;

  -- Büyük-küçük harf normalizasyonu
  UPDATE public.classes SET name = upper(trim(name)) WHERE name <> upper(trim(name));

  ALTER TABLE public.classes
    ADD CONSTRAINT classes_name_fixed_check CHECK (name IN ('6-A', '6-B', '6-C'));
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'classes_teacher_id_name_key') THEN
    ALTER TABLE public.classes ADD CONSTRAINT classes_teacher_id_name_key UNIQUE (teacher_id, name);
  END IF;
EXCEPTION WHEN others THEN
  NULL;
END $$;

-- 2. Ödevler: Son teslimde AI puanının otomatik yayımlanması seçeneği (varsayılan KAPALI)
ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS auto_publish_ai_on_deadline BOOLEAN NOT NULL DEFAULT false;

-- 3. Teslimler ve dosyalar: İçerik bütünlüğü (SHA-256) ve sürüm geçmişi
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS content_sha256 TEXT;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS version_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.submission_files ADD COLUMN IF NOT EXISTS sha256_hash TEXT;

-- 4. Web Push Abonelikleri tablosu (arka plan tarayıcı bildirimleri)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions(user_id);

DROP TRIGGER IF EXISTS trg_push_subscriptions_touch ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_touch BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "push_subscriptions_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_own" ON public.push_subscriptions
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 5. Kişisel Tercihler tablosu (Tema, Bildirim Tercihleri, Erişilebilirlik)
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme TEXT NOT NULL CHECK (theme IN ('light', 'dark', 'system')) DEFAULT 'system',
  push_enabled BOOLEAN NOT NULL DEFAULT false,
  assignment_reminders BOOLEAN NOT NULL DEFAULT true,
  result_notifications BOOLEAN NOT NULL DEFAULT true,
  teacher_announcements BOOLEAN NOT NULL DEFAULT true,
  font_scale TEXT NOT NULL CHECK (font_scale IN ('normal', 'large')) DEFAULT 'normal',
  high_contrast BOOLEAN NOT NULL DEFAULT false,
  reduced_motion BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_user_preferences_touch ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_touch BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "user_preferences_own" ON public.user_preferences;
CREATE POLICY "user_preferences_own" ON public.user_preferences
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 6. Profil değişmez alanlarını koruyan tetikleyiciyi güçlendir (öğrenci yalnızca full_name güncelleyebilir)
CREATE OR REPLACE FUNCTION public.protect_profile_immutable_fields()
RETURNS TRIGGER AS $$
BEGIN
  -- Yalnızca service_role (auth.uid() IS NULL) rol, e-posta, okul no, sınıf düzeyi veya aktiflik değiştirebilir
  IF auth.uid() IS NOT NULL THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Kullanıcı rolü doğrudan değiştirilemez.';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'E-posta adresi doğrudan değiştirilemez.';
    END IF;
    IF NEW.student_number IS DISTINCT FROM OLD.student_number THEN
      RAISE EXCEPTION 'Okul numarası doğrudan değiştirilemez.';
    END IF;
    IF NEW.grade_level IS DISTINCT FROM OLD.grade_level THEN
      RAISE EXCEPTION 'Sınıf seviyesi doğrudan değiştirilemez.';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active AND public.current_user_role() NOT IN ('teacher', 'admin') THEN
      RAISE EXCEPTION 'Hesap durumu yalnızca öğretmen tarafından değiştirilebilir.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 7. Değerlendirme ve teslim RLS politikalarını sıkılaştır (sonuç gizliliği + kilit koruması)
DROP POLICY IF EXISTS "evaluations_student_read_published" ON public.evaluations;
CREATE POLICY "evaluations_student_read_published" ON public.evaluations
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      LEFT JOIN public.teacher_feedback tf ON tf.submission_id = s.id
      WHERE s.id = evaluations.submission_id
        AND s.student_id = auth.uid()
        AND (
          tf.published_at IS NOT NULL
          OR (
            a.auto_publish_ai_on_deadline = true
            AND (a.status = 'closed' OR (a.deadline_at IS NOT NULL AND now() >= a.deadline_at))
          )
        )
    )
  );

DROP POLICY IF EXISTS "submissions_student_update_before_deadline" ON public.submissions;
CREATE POLICY "submissions_student_update_before_deadline" ON public.submissions
  FOR UPDATE USING (
    student_id = auth.uid()
    AND locked_at IS NULL
    AND (
      submitted_at IS NULL
      OR (reopened_until IS NOT NULL AND now() <= reopened_until)
    )
    AND EXISTS (
      SELECT 1 FROM public.assignments a
      WHERE a.id = submissions.assignment_id
        AND (
          (a.status = 'published' AND now() <= a.deadline_at)
          OR (submissions.reopened_until IS NOT NULL AND now() <= submissions.reopened_until)
        )
    )
  )
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "files_student_own" ON public.submission_files;
CREATE POLICY "files_student_own" ON public.submission_files
  FOR SELECT USING (student_id = auth.uid());

DROP POLICY IF EXISTS "files_student_insert_unlocked" ON public.submission_files;
CREATE POLICY "files_student_insert_unlocked" ON public.submission_files
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id = submission_files.submission_id
        AND s.student_id = auth.uid()
        AND s.locked_at IS NULL
        AND (
          (a.status = 'published' AND now() <= a.deadline_at)
          OR (s.reopened_until IS NOT NULL AND now() <= s.reopened_until)
        )
    )
  );

-- 8. join_class_with_code RPC: paused sınıf kayıtlarını kontrol et ve 6-A/6-B/6-C ile sınırla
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

  SELECT c.id, c.name, c.grade_level, c.teacher_id, c.join_code_active, c.registrations_paused
  INTO v_cls
  FROM public.classes c
  WHERE upper(c.join_code) = upper(trim(p_join_code));

  IF NOT FOUND OR NOT v_cls.join_code_active THEN
    RAISE EXCEPTION 'Geçersiz veya devre dışı bırakılmış sınıf davet kodu.';
  END IF;

  IF v_cls.registrations_paused THEN
    RAISE EXCEPTION 'Bu sınıf için yeni öğrenci kayıtları geçici olarak duraklatılmıştır.';
  END IF;

  IF v_cls.name NOT IN ('6-A', '6-B', '6-C') THEN
    RAISE EXCEPTION 'Yalnızca 6-A, 6-B veya 6-C sınıflarına kayıt yapılabilir.';
  END IF;

  INSERT INTO public.class_memberships (class_id, student_id, status)
  VALUES (v_cls.id, v_uid, 'active')
  ON CONFLICT ON CONSTRAINT class_memberships_class_id_student_id_key
  DO UPDATE SET status = 'active';

  RETURN QUERY SELECT v_cls.id, v_cls.name, v_cls.grade_level, v_cls.teacher_id;
END;
$$;

-- 9. Süresi dolan ödevleri kapatan RPC'yi güncelle (content_sha256 ve auto_publish_ai_on_deadline desteği)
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
    SELECT id, title, minimum_words, minimum_paragraphs, auto_publish_ai_on_deadline
    FROM public.assignments
    WHERE status = 'published' AND deadline_at IS NOT NULL AND deadline_at <= v_now
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.assignments SET status = 'closed' WHERE id = v_assignment.id;
    v_closed_count := v_closed_count + 1;

    FOR v_sub IN
      SELECT id, title, plain_text, word_count, paragraph_count, ocr_status, ocr_confidence, locked_at, reopened_until, content_sha256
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
          submission_status = v_next_status,
          content_sha256 = coalesce(
            v_sub.content_sha256,
            encode(digest(coalesce(v_sub.title, '') || E'\n' || coalesce(v_sub.plain_text, ''), 'sha256'), 'hex')
          )
      WHERE id = v_sub.id;

      IF v_eligible THEN
        INSERT INTO public.evaluation_jobs (submission_id, job_status, attempts)
        VALUES (v_sub.id, 'queued', 0)
        ON CONFLICT (submission_id) DO NOTHING;
      END IF;
    END LOOP;

    INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      NULL,
      'assignment_deadline_closed',
      'assignment',
      v_assignment.id::text,
      jsonb_build_object(
        'title', v_assignment.title,
        'closedAt', v_now,
        'autoPublishAiOnDeadline', v_assignment.auto_publish_ai_on_deadline
      )
    );
  END LOOP;

  RETURN v_closed_count;
END;
$$;

-- PostgREST şema önbelleğini hemen yenile
NOTIFY pgrst, 'reload schema';
