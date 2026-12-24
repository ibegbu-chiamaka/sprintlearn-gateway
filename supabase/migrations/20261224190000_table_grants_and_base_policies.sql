-- Table grants + base RLS policies (2026-12-24)
--
-- Live testing against the current Supabase project showed the public
-- course catalog failing with:
--   permission denied for table courses (42501)
-- The earlier migrations created tables and RLS policies but never granted
-- table privileges to the anon/authenticated roles; the original Lovable
-- project evidently supplied those grants by default, the current project
-- does not. At least one base policy ("Users can view all profiles") was
-- also missing in the current project, so this migration re-creates the
-- base policies idempotently as well.
--
-- Run AFTER 20261224180000_functional_hardening.sql. Policies that the
-- hardening migration deliberately tightened (self-enrollment, progress,
-- quiz attempts, practical submission insert/update, course creation) are
-- intentionally NOT recreated here, so the stricter versions stay in force.
-- RLS still decides which rows each role can touch; these grants only let
-- the roles reach the tables at all.

-- ---------------------------------------------------------------------------
-- 1. Grants
-- ---------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Public catalog surface for logged-out visitors.
GRANT SELECT ON public.courses TO anon;
GRANT SELECT ON public.modules TO anon;
GRANT SELECT ON public.sessions TO anon;
GRANT SELECT ON public.quizzes TO anon;
GRANT SELECT ON public.quiz_questions TO anon;
GRANT SELECT ON public.profiles TO anon;

-- Signed-in users: RLS policies below (plus the hardening migration)
-- restrict every table to the rows that user may actually access.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sessions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quizzes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quiz_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.enrollments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_progress TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quiz_attempts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.practical_submissions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.instructor_revenue TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.withdrawal_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.verification_requests TO authenticated;

-- Helper functions used inside RLS policies.
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_profile_id(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Make sure RLS is on everywhere
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practical_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instructor_revenue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawal_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Base policies (idempotent re-creation)
-- ---------------------------------------------------------------------------

-- Profiles. NOTE: "Users can view all profiles" exposes profile emails to
-- anyone with the anon key. That is the pre-existing design the current
-- admin/instructor screens rely on; see the tradeoff note in the hardening
-- migration. Restrict once those queries move to public_profiles.
DROP POLICY IF EXISTS "Users can view all profiles" ON public.profiles;
CREATE POLICY "Users can view all profiles" ON public.profiles
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can update any profile" ON public.profiles;
CREATE POLICY "Admins can update any profile" ON public.profiles
  FOR UPDATE USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- User roles
DROP POLICY IF EXISTS "Admins can manage user roles" ON public.user_roles;
CREATE POLICY "Admins can manage user roles" ON public.user_roles
  FOR ALL USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Users can view own roles" ON public.user_roles;
CREATE POLICY "Users can view own roles" ON public.user_roles
  FOR SELECT USING (auth.uid() = user_id);

-- Courses (creation policy is the stricter hardening version; not touched)
DROP POLICY IF EXISTS "Anyone can view published courses" ON public.courses;
CREATE POLICY "Anyone can view published courses" ON public.courses
  FOR SELECT USING (
    is_published = true
    OR instructor_id = public.get_profile_id(auth.uid())
  );

DROP POLICY IF EXISTS "Instructors can update own courses" ON public.courses;
CREATE POLICY "Instructors can update own courses" ON public.courses
  FOR UPDATE USING (instructor_id = public.get_profile_id(auth.uid()))
  WITH CHECK (instructor_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Instructors can delete own courses" ON public.courses;
CREATE POLICY "Instructors can delete own courses" ON public.courses
  FOR DELETE USING (instructor_id = public.get_profile_id(auth.uid()));

-- Modules
DROP POLICY IF EXISTS "Anyone can view modules of visible courses" ON public.modules;
CREATE POLICY "Anyone can view modules of visible courses" ON public.modules
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = modules.course_id
        AND (courses.is_published = true
             OR courses.instructor_id = public.get_profile_id(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Instructors can manage modules" ON public.modules;
CREATE POLICY "Instructors can manage modules" ON public.modules
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = modules.course_id
        AND courses.instructor_id = public.get_profile_id(auth.uid())
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = modules.course_id
        AND courses.instructor_id = public.get_profile_id(auth.uid())
    )
  );

-- Sessions
DROP POLICY IF EXISTS "Anyone can view sessions of visible courses" ON public.sessions;
CREATE POLICY "Anyone can view sessions of visible courses" ON public.sessions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.modules m
      JOIN public.courses c ON c.id = m.course_id
      WHERE m.id = sessions.module_id
        AND (c.is_published = true
             OR c.instructor_id = public.get_profile_id(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Instructors can manage sessions" ON public.sessions;
CREATE POLICY "Instructors can manage sessions" ON public.sessions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.modules m
      JOIN public.courses c ON c.id = m.course_id
      WHERE m.id = sessions.module_id
        AND c.instructor_id = public.get_profile_id(auth.uid())
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.modules m
      JOIN public.courses c ON c.id = m.course_id
      WHERE m.id = sessions.module_id
        AND c.instructor_id = public.get_profile_id(auth.uid())
    )
  );

-- Quizzes
DROP POLICY IF EXISTS "Anyone can view quizzes of visible courses" ON public.quizzes;
CREATE POLICY "Anyone can view quizzes of visible courses" ON public.quizzes
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.modules m
      JOIN public.courses c ON c.id = m.course_id
      WHERE m.id = quizzes.module_id
        AND (c.is_published = true
             OR c.instructor_id = public.get_profile_id(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Instructors can manage quizzes" ON public.quizzes;
CREATE POLICY "Instructors can manage quizzes" ON public.quizzes
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.modules m
      JOIN public.courses c ON c.id = m.course_id
      WHERE m.id = quizzes.module_id
        AND c.instructor_id = public.get_profile_id(auth.uid())
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.modules m
      JOIN public.courses c ON c.id = m.course_id
      WHERE m.id = quizzes.module_id
        AND c.instructor_id = public.get_profile_id(auth.uid())
    )
  );

-- Quiz questions
DROP POLICY IF EXISTS "Anyone can view quiz questions" ON public.quiz_questions;
CREATE POLICY "Anyone can view quiz questions" ON public.quiz_questions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.quizzes q
      JOIN public.modules m ON m.id = q.module_id
      JOIN public.courses c ON c.id = m.course_id
      WHERE q.id = quiz_questions.quiz_id
        AND (c.is_published = true
             OR c.instructor_id = public.get_profile_id(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Instructors can manage quiz questions" ON public.quiz_questions;
CREATE POLICY "Instructors can manage quiz questions" ON public.quiz_questions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.quizzes q
      JOIN public.modules m ON m.id = q.module_id
      JOIN public.courses c ON c.id = m.course_id
      WHERE q.id = quiz_questions.quiz_id
        AND c.instructor_id = public.get_profile_id(auth.uid())
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.quizzes q
      JOIN public.modules m ON m.id = q.module_id
      JOIN public.courses c ON c.id = m.course_id
      WHERE q.id = quiz_questions.quiz_id
        AND c.instructor_id = public.get_profile_id(auth.uid())
    )
  );

-- Enrollments (insert/update are the stricter hardening versions)
DROP POLICY IF EXISTS "Users can view own enrollments" ON public.enrollments;
CREATE POLICY "Users can view own enrollments" ON public.enrollments
  FOR SELECT USING (user_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Instructors can view enrollments for their courses" ON public.enrollments;
CREATE POLICY "Instructors can view enrollments for their courses" ON public.enrollments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = enrollments.course_id
        AND courses.instructor_id = public.get_profile_id(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Admins can view all enrollments" ON public.enrollments;
CREATE POLICY "Admins can view all enrollments" ON public.enrollments
  FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

-- Progress / quiz attempts (writes are the stricter hardening versions)
DROP POLICY IF EXISTS "Users can view own progress" ON public.user_progress;
CREATE POLICY "Users can view own progress" ON public.user_progress
  FOR SELECT USING (user_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Users can view own quiz attempts" ON public.quiz_attempts;
CREATE POLICY "Users can view own quiz attempts" ON public.quiz_attempts
  FOR SELECT USING (user_id = public.get_profile_id(auth.uid()));

-- Practical submissions (insert/update are the stricter hardening versions)
DROP POLICY IF EXISTS "Students can view own submissions" ON public.practical_submissions;
CREATE POLICY "Students can view own submissions" ON public.practical_submissions
  FOR SELECT USING (student_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Instructors can view submissions for their courses" ON public.practical_submissions;
CREATE POLICY "Instructors can view submissions for their courses" ON public.practical_submissions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = practical_submissions.course_id
        AND courses.instructor_id = public.get_profile_id(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Instructors can grade submissions" ON public.practical_submissions;
CREATE POLICY "Instructors can grade submissions" ON public.practical_submissions
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = practical_submissions.course_id
        AND courses.instructor_id = public.get_profile_id(auth.uid())
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses
      WHERE courses.id = practical_submissions.course_id
        AND courses.instructor_id = public.get_profile_id(auth.uid())
    )
  );

-- Instructor revenue
DROP POLICY IF EXISTS "Instructors can view own revenue" ON public.instructor_revenue;
CREATE POLICY "Instructors can view own revenue" ON public.instructor_revenue
  FOR SELECT USING (instructor_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Admins can view all revenue" ON public.instructor_revenue;
CREATE POLICY "Admins can view all revenue" ON public.instructor_revenue
  FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

-- Withdrawals
DROP POLICY IF EXISTS "Instructors can view own withdrawals" ON public.withdrawal_requests;
CREATE POLICY "Instructors can view own withdrawals" ON public.withdrawal_requests
  FOR SELECT USING (instructor_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Instructors can request withdrawals" ON public.withdrawal_requests;
CREATE POLICY "Instructors can request withdrawals" ON public.withdrawal_requests
  FOR INSERT WITH CHECK (instructor_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Admins can manage withdrawals" ON public.withdrawal_requests;
CREATE POLICY "Admins can manage withdrawals" ON public.withdrawal_requests
  FOR ALL USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Verification
DROP POLICY IF EXISTS "Instructors can view own verification" ON public.verification_requests;
CREATE POLICY "Instructors can view own verification" ON public.verification_requests
  FOR SELECT USING (instructor_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Instructors can request verification" ON public.verification_requests;
CREATE POLICY "Instructors can request verification" ON public.verification_requests
  FOR INSERT WITH CHECK (instructor_id = public.get_profile_id(auth.uid()));

DROP POLICY IF EXISTS "Admins can manage verifications" ON public.verification_requests;
CREATE POLICY "Admins can manage verifications" ON public.verification_requests
  FOR ALL USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------------
-- 4. Practical-submission storage upload/view policies
--    (update/delete own-folder policies came from the hardening migration)
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('practical-submissions', 'practical-submissions', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Students can upload their submissions" ON storage.objects;
CREATE POLICY "Students can upload their submissions"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'practical-submissions'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "Anyone can view submissions" ON storage.objects;
CREATE POLICY "Anyone can view submissions"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'practical-submissions');
