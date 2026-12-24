import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  ArrowLeft,
  Award,
  BookOpen,
  HelpCircle,
  Lock,
  Menu,
  X
} from "lucide-react";
import { toast } from "sonner";
import ModuleSidebar from "./ModuleSidebar";
import VideoPlayer from "./VideoPlayer";
import QuizModal from "./QuizModal";
import PracticalUpload from "./PracticalUpload";
import CertificateGenerator from "./CertificateGenerator";

interface Session {
  id: string;
  title: string;
  video_url: string | null;
  order_index: number;
  duration_minutes: number | null;
  module_id: string;
}

interface Module {
  id: string;
  title: string;
  description: string | null;
  order_index: number;
  course_id: string;
  sessions: Session[];
  quiz?: {
    id: string;
    title: string;
    passing_score: number;
  };
}

interface CourseWithDetails {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  instructor_id: string;
  is_practical: boolean | null;
  modules: Module[];
  instructor: {
    full_name: string | null;
  };
}

interface CompletionOverrides {
  /** Session just marked complete, before progress refetch lands. */
  completedSessionId?: string;
  /** Quiz just passed, before quiz-attempts refetch lands. */
  passedQuizId?: string;
}

export default function CoursePlayer() {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const { profile, isAdmin, loading: authLoading, profileLoading } = useAuth();
  const queryClient = useQueryClient();

  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [currentModule, setCurrentModule] = useState<Module | null>(null);
  const [quizModule, setQuizModule] = useState<Module | null>(null);
  const [showCertificate, setShowCertificate] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Optimistic local records so completion checks don't depend on refetch
  // timing (e.g. the final quiz pass arriving before quizAttempts updates).
  const [locallyCompletedIds, setLocallyCompletedIds] = useState<Set<string>>(new Set());
  const [locallyPassedQuizIds, setLocallyPassedQuizIds] = useState<Set<string>>(new Set());
  const initializedForCourseRef = useRef<string | null>(null);
  const completionRecordedForRef = useRef<string | null>(null);

  const backPath = isAdmin
    ? "/admin"
    : profile?.role === "instructor"
      ? "/dashboard/instructor"
      : "/dashboard/student";

  // Fetch course with all details
  const {
    data: course,
    isLoading: courseLoading,
    isError: courseError
  } = useQuery({
    queryKey: ["course", courseId],
    queryFn: async () => {
      const { data: courseData, error: courseErr } = await supabase
        .from("courses")
        .select(`
          *,
          instructor:profiles!courses_instructor_id_fkey(full_name)
        `)
        .eq("id", courseId!)
        .single();

      if (courseErr) throw courseErr;

      const { data: modulesData, error: modulesError } = await supabase
        .from("modules")
        .select("*")
        .eq("course_id", courseId!)
        .order("order_index");

      if (modulesError) throw modulesError;

      const moduleIds = modulesData.map((m) => m.id);

      const sessionsData =
        moduleIds.length === 0
          ? []
          : await supabase
              .from("sessions")
              .select("*")
              .in("module_id", moduleIds)
              .order("order_index")
              .then(({ data, error }) => {
                if (error) throw error;
                return data ?? [];
              });

      const quizzesData =
        moduleIds.length === 0
          ? []
          : await supabase
              .from("quizzes")
              .select("*")
              .in("module_id", moduleIds)
              .then(({ data, error }) => {
                if (error) throw error;
                return data ?? [];
              });

      const modules: Module[] = modulesData.map((module) => {
        const quiz = quizzesData.find((q) => q.module_id === module.id);
        return {
          ...module,
          sessions: sessionsData.filter((s) => s.module_id === module.id),
          quiz: quiz
            ? { ...quiz, passing_score: quiz.passing_score ?? 65 }
            : undefined
        };
      });

      return {
        ...courseData,
        modules
      } as CourseWithDetails;
    },
    enabled: !!courseId
  });

  // Fetch this student's enrollment in this course (access + completion)
  const {
    data: enrollment,
    isLoading: enrollmentLoading,
    isError: enrollmentError,
    refetch: refetchEnrollment
  } = useQuery({
    queryKey: ["enrollment", courseId, profile?.id],
    queryFn: async () => {
      if (!profile?.id || !courseId) return null;
      const { data, error } = await supabase
        .from("enrollments")
        .select("*")
        .eq("user_id", profile.id)
        .eq("course_id", courseId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!profile?.id && !!courseId
  });

  // Fetch user progress
  const { data: userProgress, isLoading: progressLoading } = useQuery({
    queryKey: ["user-progress", courseId, profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];

      const { data, error } = await supabase
        .from("user_progress")
        .select("*")
        .eq("user_id", profile.id);

      if (error) throw error;
      return data;
    },
    enabled: !!profile?.id && !!courseId
  });

  // Fetch quiz attempts
  const { data: quizAttempts, isLoading: attemptsLoading } = useQuery({
    queryKey: ["quiz-attempts", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];

      const { data, error } = await supabase
        .from("quiz_attempts")
        .select("*")
        .eq("user_id", profile.id);

      if (error) throw error;
      return data;
    },
    enabled: !!profile?.id
  });

  // Fetch practical submission (same key PracticalUpload uses, so its
  // invalidation after upload/resubmit refreshes this too)
  const { data: practicalSubmission } = useQuery({
    queryKey: ["practical-submission", courseId, profile?.id],
    queryFn: async () => {
      if (!profile?.id || !courseId) return null;
      const { data, error } = await supabase
        .from("practical_submissions")
        .select("*")
        .eq("course_id", courseId)
        .eq("student_id", profile.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!profile?.id && !!courseId
  });

  // Access: enrolled student, the course's instructor, or an admin.
  const isCourseInstructor =
    !!profile && !!course && profile.id === course.instructor_id;
  const isEnrolled = !!enrollment;
  const hasAccess = isEnrolled || isCourseInstructor || isAdmin;
  // Instructor/admin preview isn't gated by session/quiz progression.
  const isPrivilegedPreview = isCourseInstructor || isAdmin;

  // Mark session complete mutation
  const markCompleteMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      if (!profile?.id) throw new Error("You need to be signed in to save progress.");

      const { error } = await supabase.from("user_progress").upsert(
        {
          user_id: profile.id,
          session_id: sessionId,
          completed: true,
          completed_at: new Date().toISOString()
        },
        { onConflict: "user_id,session_id" }
      );

      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["user-progress"] });
    }
  });

  const isSessionCompleted = (
    sessionId: string,
    overrides?: CompletionOverrides
  ): boolean => {
    if (overrides?.completedSessionId === sessionId) return true;
    if (locallyCompletedIds.has(sessionId)) return true;
    return userProgress?.some((p) => p.session_id === sessionId && p.completed) ?? false;
  };

  const isQuizPassed = (quizId: string, overrides?: CompletionOverrides): boolean => {
    if (overrides?.passedQuizId === quizId) return true;
    if (locallyPassedQuizIds.has(quizId)) return true;
    return quizAttempts?.some((a) => a.quiz_id === quizId && a.passed) ?? false;
  };

  const isModuleAccessible = (module: Module): boolean => {
    if (!course) return false;
    if (isPrivilegedPreview) return true;
    const moduleIndex = course.modules.findIndex((m) => m.id === module.id);
    if (moduleIndex <= 0) return moduleIndex === 0;

    const prevModule = course.modules[moduleIndex - 1];
    const allPrevSessionsCompleted = prevModule.sessions.every((s) =>
      isSessionCompleted(s.id)
    );
    if (!allPrevSessionsCompleted) return false;
    if (prevModule.quiz) return isQuizPassed(prevModule.quiz.id);
    return true;
  };

  const isSessionAccessible = (session: Session, module: Module): boolean => {
    if (!course) return false;
    if (isPrivilegedPreview) return true;
    // Already-completed sessions can always be reviewed.
    if (isSessionCompleted(session.id)) return true;
    if (!isModuleAccessible(module)) return false;

    const sessionIndex = module.sessions.findIndex((s) => s.id === session.id);
    if (sessionIndex <= 0) return sessionIndex === 0;
    return isSessionCompleted(module.sessions[sessionIndex - 1].id);
  };

  const totalSessions =
    course?.modules.reduce((acc, m) => acc + m.sessions.length, 0) ?? 0;

  // Progress counts only sessions that belong to this course, capped 0-100.
  const calculateProgress = (): number => {
    if (!course || totalSessions === 0) return 0;
    const courseSessionIds = new Set(
      course.modules.flatMap((m) => m.sessions.map((s) => s.id))
    );
    const completedIds = new Set<string>();
    userProgress?.forEach((p) => {
      if (p.completed && courseSessionIds.has(p.session_id)) {
        completedIds.add(p.session_id);
      }
    });
    locallyCompletedIds.forEach((id) => {
      if (courseSessionIds.has(id)) completedIds.add(id);
    });
    const percent = Math.round((completedIds.size / totalSessions) * 100);
    return Math.min(100, Math.max(0, percent));
  };

  const allSessionsComplete = (overrides?: CompletionOverrides): boolean => {
    if (!course || totalSessions === 0) return false;
    return course.modules.every((m) =>
      m.sessions.every((s) => isSessionCompleted(s.id, overrides))
    );
  };

  const allQuizzesPassed = (overrides?: CompletionOverrides): boolean => {
    if (!course) return false;
    return course.modules.every(
      (m) => !m.quiz || isQuizPassed(m.quiz.id, overrides)
    );
  };

  const sessionsAndQuizzesComplete = (overrides?: CompletionOverrides): boolean =>
    allSessionsComplete(overrides) && allQuizzesPassed(overrides);

  const practicalPassed = practicalSubmission?.status === "pass";

  // Truly complete = sessions + quizzes done and, for practical courses,
  // the practical submission has passed.
  const isTrulyComplete = (overrides?: CompletionOverrides): boolean => {
    if (!course || !sessionsAndQuizzesComplete(overrides)) return false;
    if (course.is_practical && !practicalPassed) return false;
    return true;
  };

  const trulyComplete = isTrulyComplete();
  const sessionsQuizzesDone = sessionsAndQuizzesComplete();

  // Resume at the first incomplete accessible session once access and
  // progress data are known.
  useEffect(() => {
    if (!course || !courseId || !hasAccess) return;
    if (progressLoading || attemptsLoading) return;
    if (initializedForCourseRef.current === courseId) return;
    initializedForCourseRef.current = courseId;

    for (const module of course.modules) {
      for (const session of module.sessions) {
        if (!isSessionCompleted(session.id) && isSessionAccessible(session, module)) {
          setCurrentModule(module);
          setCurrentSession(session);
          return;
        }
      }
    }

    // No incomplete accessible session: if a quiz is the blocker, land on
    // that module's last session so the quiz can be (re)opened.
    for (const module of course.modules) {
      if (
        module.quiz &&
        !isQuizPassed(module.quiz.id) &&
        module.sessions.every((s) => isSessionCompleted(s.id)) &&
        isModuleAccessible(module)
      ) {
        setCurrentModule(module);
        setCurrentSession(module.sessions[module.sessions.length - 1] ?? null);
        return;
      }
    }

    // Everything complete (or nothing accessible): show the last session.
    for (let i = course.modules.length - 1; i >= 0; i--) {
      const module = course.modules[i];
      if (module.sessions.length > 0) {
        setCurrentModule(module);
        setCurrentSession(module.sessions[module.sessions.length - 1]);
        return;
      }
    }

    // Course has modules but no sessions, or no modules at all.
    setCurrentModule(course.modules[0] ?? null);
    setCurrentSession(null);
    // Helpers read the latest progress/attempts, which the loading flags
    // above guarantee have settled before this runs once per course.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course, courseId, hasAccess, progressLoading, attemptsLoading]);

  // Record course completion on the enrollment, best effort, once truly
  // complete (including practical pass where applicable).
  useEffect(() => {
    if (!trulyComplete || !enrollment || enrollment.completed_at) return;
    if (completionRecordedForRef.current === enrollment.id) return;
    completionRecordedForRef.current = enrollment.id;

    supabase
      .from("enrollments")
      .update({ completed_at: new Date().toISOString() })
      .eq("id", enrollment.id)
      .is("completed_at", null)
      .then(({ error }) => {
        if (error) {
          console.error("Failed to record course completion:", error);
          return;
        }
        queryClient.invalidateQueries({ queryKey: ["enrollment"] });
        queryClient.invalidateQueries({ queryKey: ["enrollments"] });
        queryClient.invalidateQueries({ queryKey: ["my-enrollments"] });
      });
  }, [trulyComplete, enrollment, queryClient]);

  const handleSessionSelect = (session: Session, module: Module) => {
    if (isSessionAccessible(session, module)) {
      setCurrentSession(session);
      setCurrentModule(module);
      setSidebarOpen(false);
    }
  };

  const handleQuizSelect = (module: Module) => {
    if (!module.quiz) return;
    const eligible =
      isModuleAccessible(module) &&
      (module.sessions.every((s) => isSessionCompleted(s.id)) ||
        isQuizPassed(module.quiz.id));
    if (!eligible) return;
    setQuizModule(module);
    setSidebarOpen(false);
  };

  /** After the final module: certificate, practical upload, or a nudge. */
  const handleCourseEnd = (overrides?: CompletionOverrides) => {
    if (isTrulyComplete(overrides)) {
      if (isEnrolled) setShowCertificate(true);
      return;
    }
    if (!isEnrolled) return;
    if (sessionsAndQuizzesComplete(overrides) && course?.is_practical && !practicalPassed) {
      toast.info(
        practicalSubmission
          ? "All sessions and quizzes are complete. Your certificate will be available once your practical project passes review."
          : "All sessions and quizzes are complete — submit your practical project below to finish the course."
      );
    } else if (allSessionsComplete(overrides) && !allQuizzesPassed(overrides)) {
      toast.info(
        "All sessions are complete — pass the remaining module quiz to finish the course. You can open it from the course menu."
      );
    }
  };

  const goToModule = (module: Module) => {
    setCurrentModule(module);
    setCurrentSession(module.sessions[0] ?? null);
  };

  const handleSessionComplete = async () => {
    if (!currentSession || !currentModule || !course) return;
    if (markCompleteMutation.isPending) return;

    const completedSession = currentSession;
    const completedModule = currentModule;
    const overrides: CompletionOverrides = { completedSessionId: completedSession.id };

    // Optimistic local completion; rolled back if saving fails.
    setLocallyCompletedIds((prev) => new Set(prev).add(completedSession.id));

    try {
      await markCompleteMutation.mutateAsync(completedSession.id);
    } catch (err) {
      setLocallyCompletedIds((prev) => {
        const next = new Set(prev);
        next.delete(completedSession.id);
        return next;
      });
      toast.error(
        `Couldn't save your progress: ${
          err instanceof Error ? err.message : "please try again."
        }`
      );
      return;
    }

    const sessionIndex = completedModule.sessions.findIndex(
      (s) => s.id === completedSession.id
    );
    const isLastSession = sessionIndex === completedModule.sessions.length - 1;

    if (!isLastSession) {
      setCurrentSession(completedModule.sessions[sessionIndex + 1]);
      return;
    }

    // Last session of the module: quiz first, if it hasn't been passed yet.
    if (completedModule.quiz && !isQuizPassed(completedModule.quiz.id)) {
      setQuizModule(completedModule);
      return;
    }

    const moduleIndex = course.modules.findIndex((m) => m.id === completedModule.id);
    if (moduleIndex < course.modules.length - 1) {
      goToModule(course.modules[moduleIndex + 1]);
    } else {
      handleCourseEnd(overrides);
    }
  };

  const handleQuizComplete = (passed: boolean) => {
    const completedQuizModule = quizModule;
    setQuizModule(null);
    if (!passed || !course || !completedQuizModule?.quiz) return;

    // QuizModal only reports completion after the attempt was saved, so
    // recording the pass locally makes the checks below reliable even
    // before the quiz-attempts refetch lands.
    setLocallyPassedQuizIds((prev) => new Set(prev).add(completedQuizModule.quiz!.id));
    const overrides: CompletionOverrides = { passedQuizId: completedQuizModule.quiz.id };

    const moduleIndex = course.modules.findIndex(
      (m) => m.id === completedQuizModule.id
    );
    const isFinalModule = moduleIndex === course.modules.length - 1;

    if (isFinalModule) {
      setCurrentModule(completedQuizModule);
      if (completedQuizModule.sessions.length > 0) {
        setCurrentSession(
          completedQuizModule.sessions[completedQuizModule.sessions.length - 1]
        );
      }
      handleCourseEnd(overrides);
    } else if (currentModule?.id === completedQuizModule.id) {
      goToModule(course.modules[moduleIndex + 1]);
    }
    // Retaking an earlier module's quiz from elsewhere just closes the modal.
  };

  if (
    authLoading ||
    (profileLoading && !profile && !isAdmin) ||
    courseLoading ||
    (!!profile && enrollmentLoading)
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sprint" />
      </div>
    );
  }

  if (!course || courseError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-4 max-w-md">
          <BookOpen className="w-12 h-12 text-muted-foreground mx-auto" />
          <h1 className="text-xl font-bold text-foreground">Course not found</h1>
          <p className="text-muted-foreground">
            This course may have been removed, or the link is incorrect.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="sprint" asChild>
              <Link to="/courses">Browse courses</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to={backPath}>Back to dashboard</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-4 max-w-md">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-bold text-foreground">
            You don't have access to this course yet
          </h1>
          <p className="text-muted-foreground">
            {enrollmentError
              ? "We couldn't verify your enrollment for this course. Please try again, or view the course details to enroll."
              : `"${course.title}" is available to enrolled students. Enroll from the course page to start learning.`}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {enrollmentError && (
              <Button variant="outline" onClick={() => refetchEnrollment()}>
                Try again
              </Button>
            )}
            <Button variant="sprint" asChild>
              <Link to={`/courses/${course.id}`}>View course details</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/courses">Browse courses</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link to={backPath}>Back to dashboard</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const progress = calculateProgress();
  const currentModuleQuizEligible =
    !!currentModule?.quiz &&
    isModuleAccessible(currentModule) &&
    (currentModule.sessions.every((s) => isSessionCompleted(s.id)) ||
      isQuizPassed(currentModule.quiz.id));

  return (
    <div className="min-h-screen bg-background flex">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close course menu"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-primary/50 lg:hidden"
        />
      )}

      {/* Sidebar: drawer on small screens, static column on large */}
      <div
        className={
          sidebarOpen
            ? "fixed inset-y-0 left-0 z-40 shadow-xl lg:static lg:z-auto lg:shadow-none"
            : "hidden lg:block"
        }
      >
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close course menu"
            onClick={() => setSidebarOpen(false)}
            className="absolute top-4 right-4 z-50 text-sidebar-foreground lg:hidden"
          >
            <X className="w-6 h-6" />
          </button>
        )}
        <ModuleSidebar
          course={course}
          currentSession={currentSession}
          currentModule={currentModule}
          userProgress={userProgress || []}
          quizAttempts={quizAttempts || []}
          onSessionSelect={handleSessionSelect}
          onQuizSelect={handleQuizSelect}
          isSessionAccessible={isSessionAccessible}
          isModuleAccessible={isModuleAccessible}
          isSessionCompleted={(sessionId) => isSessionCompleted(sessionId)}
          progress={progress}
        />
      </div>

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-auto">
        <header className="sticky top-0 z-10 bg-background/80 backdrop-blur-lg border-b border-border px-4 sm:px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 sm:gap-4 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open course menu"
                onClick={() => setSidebarOpen(true)}
              >
                <Menu className="w-5 h-5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Back to dashboard"
                onClick={() => navigate(backPath)}
              >
                <ArrowLeft className="w-5 h-5" />
              </Button>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-foreground line-clamp-1">
                  {course.title}
                </h1>
                <p className="text-sm text-muted-foreground line-clamp-1">
                  {[currentModule?.title, currentSession?.title]
                    .filter(Boolean)
                    .join(" - ") || "Course content"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right hidden sm:block">
                <p className="text-sm font-medium text-foreground">
                  {progress}% Complete
                </p>
                <Progress value={progress} className="w-24 sm:w-32 h-2" />
              </div>
              {trulyComplete && isEnrolled && (
                <Button
                  variant="sprint"
                  size="sm"
                  onClick={() => setShowCertificate(true)}
                >
                  <Award className="w-4 h-4 mr-2" />
                  Get Certificate
                </Button>
              )}
            </div>
          </div>
        </header>

        <div className="p-4 sm:p-6">
          {course.modules.length === 0 ? (
            <div className="text-center space-y-4 py-16 max-w-md mx-auto">
              <BookOpen className="w-12 h-12 text-muted-foreground mx-auto" />
              <h2 className="text-xl font-bold text-foreground">
                No content yet
              </h2>
              <p className="text-muted-foreground">
                Your instructor hasn't added any modules to this course yet.
                Check back later.
              </p>
              <Button variant="outline" asChild>
                <Link to={backPath}>Back to dashboard</Link>
              </Button>
            </div>
          ) : currentSession ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={currentSession.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.3 }}
              >
                <VideoPlayer
                  key={currentSession.id}
                  session={currentSession}
                  isCompleted={isSessionCompleted(currentSession.id)}
                  onComplete={handleSessionComplete}
                />
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="text-center space-y-4 py-16 max-w-md mx-auto">
              <BookOpen className="w-12 h-12 text-muted-foreground mx-auto" />
              <h2 className="text-xl font-bold text-foreground">
                {currentModule
                  ? `No sessions in "${currentModule.title}" yet`
                  : "Select a session to begin"}
              </h2>
              <p className="text-muted-foreground">
                {currentModule && currentModule.sessions.length === 0
                  ? "Your instructor hasn't added any sessions to this module yet."
                  : "Choose a session from the course menu to start learning."}
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {currentModuleQuizEligible && currentModule && (
                  <Button
                    variant="sprint"
                    onClick={() => handleQuizSelect(currentModule)}
                  >
                    <HelpCircle className="w-4 h-4 mr-2" />
                    Take module quiz
                  </Button>
                )}
                <Button variant="outline" asChild>
                  <Link to={backPath}>Back to dashboard</Link>
                </Button>
              </div>
            </div>
          )}

          {/* Practical upload: shown once sessions + quizzes are done,
              before and after the practical passes. Certificate stays
              gated on the practical pass via isTrulyComplete. */}
          {isEnrolled && course.is_practical && sessionsQuizzesDone && (
            <PracticalUpload courseId={course.id} />
          )}
        </div>
      </main>

      {/* Quiz Modal */}
      {quizModule?.quiz && (
        <QuizModal
          key={quizModule.quiz.id}
          quiz={quizModule.quiz}
          onComplete={handleQuizComplete}
          onClose={() => setQuizModule(null)}
        />
      )}

      {/* Certificate Modal — only when truly complete, practical included */}
      {showCertificate && trulyComplete && isEnrolled && (
        <CertificateGenerator
          course={course}
          onClose={() => setShowCertificate(false)}
        />
      )}
    </div>
  );
}
