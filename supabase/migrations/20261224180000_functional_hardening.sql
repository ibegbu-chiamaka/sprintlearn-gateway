-- Functional hardening pass (2026-12-24)
--
-- IMPORTANT: this migration is NOT applied automatically by the app deploy.
-- It must be applied manually against the Supabase project (SQL editor,
-- `supabase db push`, or the migration pipeline) before the RLS guarantees
-- below take effect. Several client behaviours (admin course moderation,
-- free-only self-enrollment, enrollment-count RPC) assume it has run.
--
-- Written to be re-runnable where practical: policies are dropped if they
-- exist before being recreated, functions/views use CREATE OR REPLACE, and
-- triggers are dropped before creation.

-- ---------------------------------------------------------------------------
-- 0. Schema bits the client now relies on (no-ops if already present)
-- ---------------------------------------------------------------------------

-- Course category (added by an earlier migration; repeated defensively so
-- the course builder's category select works even if that one was skipped).
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS category text DEFAULT 'general';

-- ---------------------------------------------------------------------------
-- 1. Public enrollment counts
--
-- The catalog needs per-course enrollment counts, but enrollments RLS only
-- lets users see their own rows (plus instructors/admins). This
-- SECURITY DEFINER function exposes aggregate counts for published courses
-- only -- no user-level data.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_course_enrollment_counts()
RETURNS TABLE (course_id uuid, enrollment_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id AS course_id, count(e.id) AS enrollment_count
  FROM public.courses c
  LEFT JOIN public.enrollments e ON e.course_id = c.id
  WHERE c.is_published = true
  GROUP BY c.id
$$;

REVOKE ALL ON FUNCTION public.get_course_enrollment_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_course_enrollment_counts() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Prevent profile self-escalation
--
-- "Users can update own profile" / "Admins can update any profile" govern
-- WHICH rows may be updated, but not which columns. Without this trigger a
-- student could set their own role to 'instructor' or flip
-- is_verified_expert with a direct PostgREST call. Admins and the service
-- role (auth.uid() IS NULL) are exempt.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_profile_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin')
     AND (
       NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_verified_expert IS DISTINCT FROM OLD.is_verified_expert
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
     ) THEN
    RAISE EXCEPTION 'You cannot change your role, verification status, email, or account link'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_profile_self_escalation ON public.profiles;
CREATE TRIGGER prevent_profile_self_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_self_escalation();

-- ---------------------------------------------------------------------------
-- 3. Access helpers (SECURITY DEFINER so policy checks don't depend on the
--    caller's row visibility in the joined tables)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_enrolled_in_course(_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.enrollments
    WHERE course_id = _course_id
      AND user_id = public.get_profile_id(auth.uid())
  )
$$;

CREATE OR REPLACE FUNCTION public.is_course_instructor(_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.courses
    WHERE id = _course_id
      AND instructor_id = public.get_profile_id(auth.uid())
  )
$$;

-- May the caller act inside this course (progress, quiz attempts,
-- practical submissions)? Enrolled students, the course instructor, admins.
CREATE OR REPLACE FUNCTION public.can_access_course(_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(auth.uid(), 'admin')
      OR public.is_course_instructor(_course_id)
      OR public.is_enrolled_in_course(_course_id)
$$;

CREATE OR REPLACE FUNCTION public.can_access_session(_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.sessions s
    JOIN public.modules m ON m.id = s.module_id
    WHERE s.id = _session_id
      AND public.can_access_course(m.course_id)
  )
$$;

CREATE OR REPLACE FUNCTION public.can_access_quiz(_quiz_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.quizzes q
    JOIN public.modules m ON m.id = q.module_id
    WHERE q.id = _quiz_id
      AND public.can_access_course(m.course_id)
  )
$$;

GRANT EXECUTE ON FUNCTION public.is_enrolled_in_course(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_course_instructor(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_course(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_session(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_quiz(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Admin course/content visibility for moderation
--
-- Existing course SELECT only covers published courses or the owning
-- instructor, so admins could not see (or unpublish/delete) other
-- instructors' drafts. Same for the content tables.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Admins can view all courses" ON public.courses;
CREATE POLICY "Admins can view all courses"
  ON public.courses FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can update any course" ON public.courses;
CREATE POLICY "Admins can update any course"
  ON public.courses FOR UPDATE
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete any course" ON public.courses;
CREATE POLICY "Admins can delete any course"
  ON public.courses FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can view all modules" ON public.modules;
CREATE POLICY "Admins can view all modules"
  ON public.modules FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can view all sessions" ON public.sessions;
CREATE POLICY "Admins can view all sessions"
  ON public.sessions FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can view all quizzes" ON public.quizzes;
CREATE POLICY "Admins can view all quizzes"
  ON public.quizzes FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can view all quiz questions" ON public.quiz_questions;
CREATE POLICY "Admins can view all quiz questions"
  ON public.quiz_questions FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------------
-- 5. Only instructors (or admins) can create courses
--
-- Previously any signed-in profile could insert a course row naming
-- themselves instructor, including student accounts.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Instructors can create courses" ON public.courses;
CREATE POLICY "Instructors can create courses"
  ON public.courses FOR INSERT
  WITH CHECK (
    instructor_id = public.get_profile_id(auth.uid())
    AND (
      public.has_role(auth.uid(), 'admin')
      OR EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE profiles.id = public.get_profile_id(auth.uid())
          AND profiles.role = 'instructor'
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Self-enrollment only into published, free courses
--
-- Payments are deferred, so a direct insert must not grant access to paid
-- or unpublished courses. The course instructor and admins may still
-- enroll themselves (preview/support). Paid enrollment will need a
-- server-side path (payment webhook / service role) in the payment phase.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can enroll themselves" ON public.enrollments;
CREATE POLICY "Users can enroll themselves"
  ON public.enrollments FOR INSERT
  WITH CHECK (
    user_id = public.get_profile_id(auth.uid())
    AND (
      public.has_role(auth.uid(), 'admin')
      OR public.is_course_instructor(course_id)
      OR EXISTS (
        SELECT 1
        FROM public.courses
        WHERE courses.id = enrollments.course_id
          AND courses.is_published = true
          AND coalesce(courses.price, 0) = 0
      )
    )
  );

-- Enrollments had no UPDATE policy at all, so recording course completion
-- (completed_at) silently matched zero rows. Allow owners to update their
-- enrollment, with a trigger so they cannot retarget it at another
-- (e.g. paid) course or another user.
DROP POLICY IF EXISTS "Users can update own enrollments" ON public.enrollments;
CREATE POLICY "Users can update own enrollments"
  ON public.enrollments FOR UPDATE
  USING (user_id = public.get_profile_id(auth.uid()))
  WITH CHECK (user_id = public.get_profile_id(auth.uid()));

CREATE OR REPLACE FUNCTION public.prevent_enrollment_tampering()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin')
     AND (
       NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.course_id IS DISTINCT FROM OLD.course_id
       OR NEW.enrolled_at IS DISTINCT FROM OLD.enrolled_at
     ) THEN
    RAISE EXCEPTION 'You cannot change which user or course an enrollment belongs to'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_enrollment_tampering ON public.enrollments;
CREATE TRIGGER prevent_enrollment_tampering
  BEFORE UPDATE ON public.enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_enrollment_tampering();

-- ---------------------------------------------------------------------------
-- 7. Progress / quiz attempts / practical submissions require access
--
-- Previously any signed-in user could insert progress, quiz attempts, or
-- submissions for courses they never enrolled in (e.g. fabricating a
-- passing quiz attempt). Now the caller must be enrolled in the course
-- containing the session/quiz, be its instructor, or be an admin.
-- ---------------------------------------------------------------------------

-- user_progress INSERT (note the original policy name says "update")
DROP POLICY IF EXISTS "Users can update own progress" ON public.user_progress;
CREATE POLICY "Users can update own progress"
  ON public.user_progress FOR INSERT
  WITH CHECK (
    user_id = public.get_profile_id(auth.uid())
    AND public.can_access_session(session_id)
  );

-- user_progress UPDATE (the upsert path must not bypass the insert check)
DROP POLICY IF EXISTS "Users can modify own progress" ON public.user_progress;
CREATE POLICY "Users can modify own progress"
  ON public.user_progress FOR UPDATE
  USING (user_id = public.get_profile_id(auth.uid()))
  WITH CHECK (
    user_id = public.get_profile_id(auth.uid())
    AND public.can_access_session(session_id)
  );

DROP POLICY IF EXISTS "Users can submit quiz attempts" ON public.quiz_attempts;
CREATE POLICY "Users can submit quiz attempts"
  ON public.quiz_attempts FOR INSERT
  WITH CHECK (
    user_id = public.get_profile_id(auth.uid())
    AND public.can_access_quiz(quiz_id)
  );

DROP POLICY IF EXISTS "Students can submit projects" ON public.practical_submissions;
CREATE POLICY "Students can submit projects"
  ON public.practical_submissions FOR INSERT
  WITH CHECK (
    student_id = public.get_profile_id(auth.uid())
    AND public.can_access_course(course_id)
    -- A fresh submission always starts ungraded.
    AND coalesce(status, 'pending') = 'pending'
    AND feedback IS NULL
    AND reviewed_at IS NULL
  );

-- Students may update their own submission (resubmit), but may not move it
-- to another student/course; the trigger below guards the grading fields.
DROP POLICY IF EXISTS "Students can update own submissions" ON public.practical_submissions;
CREATE POLICY "Students can update own submissions"
  ON public.practical_submissions FOR UPDATE
  USING (student_id = public.get_profile_id(auth.uid()))
  WITH CHECK (student_id = public.get_profile_id(auth.uid()));

-- ---------------------------------------------------------------------------
-- 8. Students cannot grade their own practical submissions
--
-- The student UPDATE policy above would otherwise let a student set
-- status = 'pass' (plus feedback/reviewed_at) on their own row. The course
-- instructor, admins, and the service role may grade; everyone else may
-- only (re)submit, which means status back to 'pending' with feedback and
-- reviewed_at cleared.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_practical_self_grading()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR public.has_role(auth.uid(), 'admin')
     OR public.is_course_instructor(OLD.course_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.course_id IS DISTINCT FROM OLD.course_id THEN
    RAISE EXCEPTION 'You cannot move a submission to another student or course'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM 'pending'::public.submission_status
     OR NEW.feedback IS NOT NULL
     OR NEW.reviewed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Only the course instructor can grade a submission'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_practical_self_grading ON public.practical_submissions;
CREATE TRIGGER prevent_practical_self_grading
  BEFORE UPDATE ON public.practical_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_practical_self_grading();

-- ---------------------------------------------------------------------------
-- 9. Profile exposure: public subset view (tradeoff documented)
--
-- "Users can view all profiles" (SELECT USING (true)) still exists because
-- current admin/instructor screens join profiles for instructor names AND
-- emails, and PostgREST embeds would break if the base-table policy were
-- tightened before those queries move. That means profile emails are
-- readable by anyone with the anon key -- a known, accepted-for-now
-- tradeoff, NOT a safe end state.
--
-- This view is the migration path: public-facing code should read
-- public_profiles (no email/user_id), after which the base policy can be
-- restricted to own-profile + admin and email lookups moved behind an
-- admin-only RPC.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.public_profiles AS
  SELECT id, full_name, avatar_url, bio, role, is_verified_expert
  FROM public.profiles;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

COMMENT ON VIEW public.public_profiles IS
  'Public-safe profile subset (no email/user_id). Prefer this over public.profiles in public-facing queries.';

-- Some projects do not have this exact policy name (renamed or created by a
-- different migration path), so only comment on it when it exists. Failing
-- here would roll back the whole migration over a documentation comment.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'profiles'
      AND policyname = 'Users can view all profiles'
  ) THEN
    EXECUTE $comment$
      COMMENT ON POLICY "Users can view all profiles" ON public.profiles IS
        'KNOWN TRADEOFF: exposes profile emails to anon/authenticated because admin/instructor joins still read profiles directly. Restrict to own+admin once those queries move to public_profiles / an admin RPC.'
    $comment$;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 10. Practical-submission storage
--
-- The bucket stays public for now: practical_submissions.file_url stores a
-- plain public URL that instructor/admin screens link to directly, and
-- switching to a private bucket + signed URLs would break every stored
-- file_url until the upload/read code is migrated. Accepted tradeoff:
-- anyone with a submission file URL can open it. Revisit with signed URLs
-- in a later pass.
--
-- What we can tighten today: owners may replace/delete files in their own
-- folder (first path segment = auth uid), matching the existing INSERT
-- policy. SELECT remains public while the bucket is public.
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('practical-submissions', 'practical-submissions', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Students can update their submissions" ON storage.objects;
CREATE POLICY "Students can update their submissions"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'practical-submissions'
    AND auth.uid()::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'practical-submissions'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "Students can delete their submissions" ON storage.objects;
CREATE POLICY "Students can delete their submissions"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'practical-submissions'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );
