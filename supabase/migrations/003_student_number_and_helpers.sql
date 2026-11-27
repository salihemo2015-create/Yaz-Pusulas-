-- Idempotent incremental migration for student_number on existing Supabase instances
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS student_number TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS grade_level TEXT;
CREATE INDEX IF NOT EXISTS idx_profiles_student_number ON public.profiles(student_number);

NOTIFY pgrst, 'reload schema';

