-- Instructor verification gates (policy chosen 2026-12-24).
--
-- Verification (profiles.is_verified_expert, approved via the admin
-- Verification Queue) is REQUIRED before:
--   (a) publishing a paid course, and
--   (b) requesting a payout/withdrawal.
-- Drafts (including paid drafts) and free published courses do NOT require
-- verification.
--
-- Enforcement is via BEFORE INSERT/UPDATE triggers, so existing rows are
-- grandfathered: already-published paid courses stay published and untouched
-- until someone writes to them. Note this means an unverified instructor
-- cannot save edits to an already-published paid course until verified
-- (unpublishing, or setting the price to 0, always works), and admins can
-- still moderate (unpublish/delete) any course.
--
-- Exceptions: admins (public.has_role(auth.uid(), 'admin')) and
-- service-role / SQL Editor sessions (auth.uid() IS NULL) bypass the gate.
--
-- Idempotent / re-runnable: functions use CREATE OR REPLACE and triggers are
-- dropped if they exist before being recreated.

-- ---------------------------------------------------------------------------
-- (a) Paid course publishing gate
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_paid_course_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  instructor_verified boolean;
BEGIN
  -- Only gate published, paid courses. Drafts and free courses are fine.
  IF NEW.is_published IS DISTINCT FROM true
     OR COALESCE(NEW.price, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  -- Admins and service-role / SQL Editor sessions bypass the gate.
  IF auth.uid() IS NULL
     OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  SELECT p.is_verified_expert
    INTO instructor_verified
    FROM public.profiles p
   WHERE p.id = NEW.instructor_id;

  IF COALESCE(instructor_verified, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Instructor verification is required before publishing a paid course. Request verification from the Verification tab of your instructor dashboard.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_paid_course_verification ON public.courses;
CREATE TRIGGER enforce_paid_course_verification
  BEFORE INSERT OR UPDATE ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_paid_course_verification();

-- ---------------------------------------------------------------------------
-- (b) Payout / withdrawal request gate
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_withdrawal_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  instructor_verified boolean;
BEGIN
  -- Admins and service-role / SQL Editor sessions bypass the gate.
  IF auth.uid() IS NULL
     OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  SELECT p.is_verified_expert
    INTO instructor_verified
    FROM public.profiles p
   WHERE p.id = NEW.instructor_id;

  IF COALESCE(instructor_verified, false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Instructor verification is required before requesting a payout. Request verification from the Verification tab of your instructor dashboard.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_withdrawal_verification ON public.withdrawal_requests;
CREATE TRIGGER enforce_withdrawal_verification
  BEFORE INSERT ON public.withdrawal_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_withdrawal_verification();
