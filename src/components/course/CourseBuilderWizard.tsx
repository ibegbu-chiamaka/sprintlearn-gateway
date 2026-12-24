import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { 
  ArrowLeft, 
  ArrowRight, 
  BookOpen,
  Plus,
  Trash2,
  Video,
  HelpCircle,
  Check,
  Loader2,
  X,
  ChevronUp,
  ChevronDown,
  Save,
  ShieldCheck
} from "lucide-react";
import { toast } from "sonner";

interface Module {
  /** Local list key (stable while editing). */
  id: string;
  /** Database row id once saved/loaded; undefined for brand-new modules. */
  dbId?: string;
  /** Database quiz row id for this module, once saved/loaded. */
  quizId?: string;
  title: string;
  description: string;
  sessions: Session[];
  quiz: QuizQuestion[];
  passingScore: number;
}

export const COURSE_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "programming", label: "Programming" },
  { value: "design", label: "Design" },
  { value: "business", label: "Business" },
  { value: "marketing", label: "Marketing" },
  { value: "data-science", label: "Data Science" },
  { value: "language", label: "Language" },
  { value: "other", label: "Other" },
] as const;

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

interface Session {
  id: string;
  dbId?: string;
  title: string;
  videoUrl: string;
  duration: number;
}

interface QuizQuestion {
  id: string;
  dbId?: string;
  question: string;
  options: string[];
  correctAnswer: number;
}

const STEPS = [
  { id: 1, title: "Course Details", description: "Basic information" },
  { id: 2, title: "Modules & Sessions", description: "Content structure" },
  { id: 3, title: "Quizzes", description: "Module assessments" },
  { id: 4, title: "Review & Publish", description: "Final check" }
];

type SaveMode = "draft" | "publish" | "save";

export default function CourseBuilderWizard() {
  const navigate = useNavigate();
  const { courseId: routeCourseId } = useParams<{ courseId: string }>();
  const { profile, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [currentStep, setCurrentStep] = useState(1);
  // Database id once the course exists (loaded for editing, or after the
  // first draft save during creation). Further saves update this course.
  const [courseId, setCourseId] = useState<string | null>(routeCourseId ?? null);
  const [isPublished, setIsPublished] = useState(false);
  const [loadingCourse, setLoadingCourse] = useState(!!routeCourseId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const loadedCourseIdRef = useRef<string | null>(null);

  // Step 1: Course details
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [isPractical, setIsPractical] = useState(false);
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [category, setCategory] = useState<string>("general");

  // Step 2: Modules & Sessions
  const [modules, setModules] = useState<Module[]>([
    {
      id: crypto.randomUUID(),
      title: "Module 1",
      description: "",
      sessions: [{ id: crypto.randomUUID(), title: "Session 1", videoUrl: "", duration: 10 }],
      quiz: [],
      passingScore: 65
    }
  ]);

  // Currently selected module for quiz
  const [selectedModuleIndex, setSelectedModuleIndex] = useState(0);

  // Load an existing course (draft resume or full edit) with all content.
  useEffect(() => {
    if (!routeCourseId || !profile?.id) return;
    if (loadedCourseIdRef.current === routeCourseId) return;
    loadedCourseIdRef.current = routeCourseId;

    let cancelled = false;
    (async () => {
      setLoadingCourse(true);
      setLoadError(null);
      try {
        const { data: course, error: courseError } = await supabase
          .from("courses")
          .select("*")
          .eq("id", routeCourseId)
          .maybeSingle();
        if (courseError) throw courseError;
        if (!course) throw new Error("Course not found.");
        if (course.instructor_id !== profile.id && !isAdmin) {
          throw new Error("You can only edit your own courses.");
        }

        const { data: moduleRows, error: modulesError } = await supabase
          .from("modules")
          .select("*")
          .eq("course_id", routeCourseId)
          .order("order_index", { ascending: true });
        if (modulesError) throw modulesError;

        const moduleIds = (moduleRows ?? []).map((m) => m.id);
        const [sessionsRes, quizzesRes] = await Promise.all([
          moduleIds.length
            ? supabase.from("sessions").select("*").in("module_id", moduleIds)
                .order("order_index", { ascending: true })
            : Promise.resolve({ data: [], error: null }),
          moduleIds.length
            ? supabase.from("quizzes").select("*").in("module_id", moduleIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (sessionsRes.error) throw sessionsRes.error;
        if (quizzesRes.error) throw quizzesRes.error;

        const quizIds = (quizzesRes.data ?? []).map((q) => q.id);
        const questionsRes = quizIds.length
          ? await supabase.from("quiz_questions").select("*").in("quiz_id", quizIds)
              .order("order_index", { ascending: true })
          : { data: [], error: null };
        if (questionsRes.error) throw questionsRes.error;

        if (cancelled) return;

        setCourseId(course.id);
        setIsPublished(!!course.is_published);
        setTitle(course.title ?? "");
        setDescription(course.description ?? "");
        setPrice(course.price ? String(course.price) : "");
        setCategory(course.category || "general");
        setIsPractical(!!course.is_practical);
        setThumbnailUrl(course.thumbnail_url ?? "");

        const loadedModules: Module[] = (moduleRows ?? []).map((m) => {
          const quiz = (quizzesRes.data ?? []).find((q) => q.module_id === m.id);
          return {
            id: m.id,
            dbId: m.id,
            quizId: quiz?.id,
            title: m.title ?? "",
            description: m.description ?? "",
            sessions: (sessionsRes.data ?? [])
              .filter((s) => s.module_id === m.id)
              .map((s) => ({
                id: s.id,
                dbId: s.id,
                title: s.title ?? "",
                videoUrl: s.video_url ?? "",
                duration: s.duration_minutes ?? 0,
              })),
            quiz: quiz
              ? (questionsRes.data ?? [])
                  .filter((q) => q.quiz_id === quiz.id)
                  .map((q) => ({
                    id: q.id,
                    dbId: q.id,
                    question: q.question ?? "",
                    options: Array.isArray(q.options)
                      ? (q.options as unknown[]).map((o) => String(o ?? ""))
                      : ["", "", "", ""],
                    correctAnswer: q.correct_answer ?? 0,
                  }))
              : [],
            passingScore: quiz?.passing_score ?? 65,
          };
        });

        setModules(
          loadedModules.length > 0
            ? loadedModules
            : [{
                id: crypto.randomUUID(),
                title: "Module 1",
                description: "",
                sessions: [{ id: crypto.randomUUID(), title: "Session 1", videoUrl: "", duration: 10 }],
                quiz: [],
                passingScore: 65,
              }]
        );
        setSelectedModuleIndex(0);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "Could not load this course."
          );
        }
      } finally {
        if (!cancelled) setLoadingCourse(false);
      }
    })();

    return () => { cancelled = true; };
  }, [routeCourseId, profile?.id, isAdmin]);

  // --- Validation -------------------------------------------------------
  // Returns a human-readable problem for a step, or null when it is valid.
  const validateStep = (step: number): string | null => {
    if (step === 1) {
      if (!title.trim()) return "Course title is required";
      if (!description.trim()) return "Course description is required";
      if (price.trim() !== "") {
        const parsed = Number(price);
        if (!Number.isFinite(parsed) || parsed < 0) {
          return "Price must be 0 or more (leave blank or 0 for a free course)";
        }
      }
      if (thumbnailUrl.trim() && !isValidHttpUrl(thumbnailUrl.trim())) {
        return "Thumbnail URL must be a valid http(s) URL";
      }
      return null;
    }
    if (step === 2) {
      for (const [i, module] of modules.entries()) {
        if (!module.title.trim()) return `Module ${i + 1} needs a title`;
        for (const [j, session] of module.sessions.entries()) {
          if (!session.title.trim()) {
            return `Session ${j + 1} in "${module.title}" needs a title`;
          }
          if (session.videoUrl.trim() && !isValidHttpUrl(session.videoUrl.trim())) {
            return `Video URL for "${session.title}" must be a valid http(s) URL`;
          }
        }
      }
      return null;
    }
    if (step === 3) {
      for (const module of modules) {
        if (module.quiz.length === 0) continue;
        if (
          !Number.isFinite(module.passingScore) ||
          module.passingScore < 1 ||
          module.passingScore > 100
        ) {
          return `Passing score for "${module.title}" must be between 1 and 100`;
        }
        for (const [k, question] of module.quiz.entries()) {
          if (!question.question.trim()) {
            return `Quiz question ${k + 1} in "${module.title}" is empty`;
          }
          if (question.options.some((option) => !option.trim())) {
            return `All options must be filled in for quiz question ${k + 1} in "${module.title}"`;
          }
          if (question.correctAnswer < 0 || question.correctAnswer >= question.options.length) {
            return `Pick a correct answer for quiz question ${k + 1} in "${module.title}"`;
          }
        }
      }
      return null;
    }
    return null;
  };

  const validateCourse = (): string | null =>
    validateStep(1) ?? validateStep(2) ?? validateStep(3);

  // --- Saving -----------------------------------------------------------
  // One save path for create / draft / edit / publish. Existing rows are
  // updated in place (ids preserved, so student progress and quiz attempts
  // survive edits); new rows are inserted; rows the instructor removed are
  // deleted. Draft saves tolerate incomplete work: only a title is required.
  // Completely blank sessions/questions are skipped on draft save; partially
  // filled rows are kept (blank titles get a placeholder) so resumed drafts
  // show what was entered. Publish runs full validation first.
  const normalizeForSave = (mode: SaveMode): Module[] => {
    const draft = mode === "draft";
    return modules
      .map((module, i) => {
        const sessions = module.sessions
          .filter((s) => !draft || s.title.trim() || s.videoUrl.trim())
          .map((s, j) => ({
            ...s,
            title: s.title.trim() || `Session ${j + 1}`,
            videoUrl: s.videoUrl.trim(),
          }));
        const quiz = module.quiz
          .filter(
            (q) =>
              !draft ||
              q.question.trim() ||
              q.options.some((o) => o.trim())
          )
          .map((q) => ({
            ...q,
            question: q.question.trim(),
            options: q.options.map((o) => o.trim()),
            correctAnswer: Math.min(
              Math.max(0, q.correctAnswer || 0),
              Math.max(0, q.options.length - 1)
            ),
          }));
        return {
          ...module,
          title: module.title.trim() || `Module ${i + 1}`,
          description: module.description.trim(),
          sessions,
          quiz,
          passingScore:
            Number.isFinite(module.passingScore) &&
            module.passingScore >= 1 &&
            module.passingScore <= 100
              ? module.passingScore
              : 65,
        };
      })
      .filter(
        (module) =>
          !draft ||
          module.dbId ||
          module.title.trim() ||
          module.sessions.length > 0 ||
          module.quiz.length > 0
      );
  };

  // Verification policy: publishing a paid course requires a verified
  // instructor (admins bypass, matching the DB trigger). Paid drafts and
  // free published courses don't need verification.
  const isVerifiedInstructor = !!profile?.is_verified_expert || isAdmin;
  const parsedPrice = price.trim() === "" ? 0 : Number(price);
  const needsVerificationForPaidPublish =
    Number.isFinite(parsedPrice) && parsedPrice > 0 && !isVerifiedInstructor;
  const verificationMessage =
    "Instructor verification is required before publishing a paid course. " +
    "You can still Save Draft (including this paid course) or publish it free; " +
    "request verification from the Verification tab of your instructor dashboard to publish paid courses and request payouts.";

  const saveCourseMutation = useMutation({
    mutationFn: async (mode: SaveMode) => {
      if (!profile?.id) throw new Error("Not authenticated");
      if (!title.trim()) {
        throw new Error("Give your course a title before saving a draft");
      }
      if (mode === "publish") {
        const validationError = validateCourse();
        if (validationError) throw new Error(validationError);
      } else if (price.trim() !== "") {
        const parsed = Number(price);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new Error("Price must be 0 or more (leave blank or 0 for a free course)");
        }
      }

      const publish =
        mode === "publish" ? true : mode === "draft" ? false : isPublished;
      if (publish && needsVerificationForPaidPublish) {
        throw new Error(verificationMessage);
      }
      const toSave = normalizeForSave(mode);

      // 1. Course row (insert once, then update the same course).
      const courseFields = {
        title: title.trim(),
        description: description.trim() || null,
        price: price.trim() === "" ? 0 : Number(price),
        category,
        is_practical: isPractical,
        thumbnail_url: thumbnailUrl.trim() || null,
        is_published: publish,
      };

      let savedCourseId = courseId;
      if (savedCourseId) {
        const { data, error } = await supabase
          .from("courses")
          .update(courseFields)
          .eq("id", savedCourseId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) {
          throw new Error(
            "Could not save this course — it may not belong to your account."
          );
        }
      } else {
        const { data, error } = await supabase
          .from("courses")
          .insert({ ...courseFields, instructor_id: profile.id })
          .select("id")
          .single();
        if (error) throw error;
        savedCourseId = data.id;
      }

      // 2. Modules: update kept, insert new, delete removed.
      const { data: existingModules, error: existingModulesError } = await supabase
        .from("modules")
        .select("id")
        .eq("course_id", savedCourseId);
      if (existingModulesError) throw existingModulesError;
      const existingModuleIds = new Set((existingModules ?? []).map((m) => m.id));
      const keptModuleIds = new Set<string>();
      const savedModules: Module[] = [];

      for (let i = 0; i < toSave.length; i++) {
        const module = toSave[i];
        const moduleFields = {
          title: module.title,
          description: module.description || null,
          order_index: i,
        };
        let moduleDbId: string;
        if (module.dbId && existingModuleIds.has(module.dbId)) {
          const { error } = await supabase
            .from("modules").update(moduleFields).eq("id", module.dbId);
          if (error) throw error;
          moduleDbId = module.dbId;
        } else {
          const { data, error } = await supabase
            .from("modules")
            .insert({ ...moduleFields, course_id: savedCourseId })
            .select("id").single();
          if (error) throw error;
          moduleDbId = data.id;
        }
        keptModuleIds.add(moduleDbId);

        // 3. Sessions for this module.
        const { data: existingSessions, error: existingSessionsError } = await supabase
          .from("sessions").select("id").eq("module_id", moduleDbId);
        if (existingSessionsError) throw existingSessionsError;
        const existingSessionIds = new Set((existingSessions ?? []).map((s) => s.id));
        const keptSessionIds = new Set<string>();
        const savedSessions: Session[] = [];

        for (let j = 0; j < module.sessions.length; j++) {
          const session = module.sessions[j];
          const sessionFields = {
            title: session.title,
            video_url: session.videoUrl || null,
            duration_minutes: session.duration || null,
            order_index: j,
          };
          let sessionDbId: string;
          if (session.dbId && existingSessionIds.has(session.dbId)) {
            const { error } = await supabase
              .from("sessions").update(sessionFields).eq("id", session.dbId);
            if (error) throw error;
            sessionDbId = session.dbId;
          } else {
            const { data, error } = await supabase
              .from("sessions")
              .insert({ ...sessionFields, module_id: moduleDbId })
              .select("id").single();
            if (error) throw error;
            sessionDbId = data.id;
          }
          keptSessionIds.add(sessionDbId);
          savedSessions.push({ ...session, dbId: sessionDbId });
        }
        const removedSessionIds = [...existingSessionIds].filter(
          (id) => !keptSessionIds.has(id)
        );
        if (removedSessionIds.length > 0) {
          const { error } = await supabase
            .from("sessions").delete().in("id", removedSessionIds);
          if (error) throw error;
        }

        // 4. Quiz + questions for this module.
        const { data: existingQuizzes, error: existingQuizzesError } = await supabase
          .from("quizzes").select("id").eq("module_id", moduleDbId);
        if (existingQuizzesError) throw existingQuizzesError;
        const existingQuizIds = (existingQuizzes ?? []).map((q) => q.id);
        let savedQuizId: string | undefined;
        const savedQuestions: QuizQuestion[] = [];

        if (module.quiz.length > 0) {
          const quizFields = {
            title: `${module.title} Quiz`,
            passing_score: module.passingScore,
          };
          if (module.quizId && existingQuizIds.includes(module.quizId)) {
            const { error } = await supabase
              .from("quizzes").update(quizFields).eq("id", module.quizId);
            if (error) throw error;
            savedQuizId = module.quizId;
          } else if (existingQuizIds.length > 0) {
            const { error } = await supabase
              .from("quizzes").update(quizFields).eq("id", existingQuizIds[0]);
            if (error) throw error;
            savedQuizId = existingQuizIds[0];
          } else {
            const { data, error } = await supabase
              .from("quizzes")
              .insert({ ...quizFields, module_id: moduleDbId })
              .select("id").single();
            if (error) throw error;
            savedQuizId = data.id;
          }
          // Remove any extra quiz rows for this module (one quiz per module).
          const extraQuizIds = existingQuizIds.filter((id) => id !== savedQuizId);
          if (extraQuizIds.length > 0) {
            const { error } = await supabase
              .from("quizzes").delete().in("id", extraQuizIds);
            if (error) throw error;
          }

          const { data: existingQuestions, error: existingQuestionsError } = await supabase
            .from("quiz_questions").select("id").eq("quiz_id", savedQuizId);
          if (existingQuestionsError) throw existingQuestionsError;
          const existingQuestionIds = new Set(
            (existingQuestions ?? []).map((q) => q.id)
          );
          const keptQuestionIds = new Set<string>();

          for (let k = 0; k < module.quiz.length; k++) {
            const question = module.quiz[k];
            const questionFields = {
              question: question.question,
              options: question.options,
              correct_answer: question.correctAnswer,
              order_index: k,
            };
            let questionDbId: string;
            if (question.dbId && existingQuestionIds.has(question.dbId)) {
              const { error } = await supabase
                .from("quiz_questions").update(questionFields).eq("id", question.dbId);
              if (error) throw error;
              questionDbId = question.dbId;
            } else {
              const { data, error } = await supabase
                .from("quiz_questions")
                .insert({ ...questionFields, quiz_id: savedQuizId })
                .select("id").single();
              if (error) throw error;
              questionDbId = data.id;
            }
            keptQuestionIds.add(questionDbId);
            savedQuestions.push({ ...question, dbId: questionDbId });
          }
          const removedQuestionIds = [...existingQuestionIds].filter(
            (id) => !keptQuestionIds.has(id)
          );
          if (removedQuestionIds.length > 0) {
            const { error } = await supabase
              .from("quiz_questions").delete().in("id", removedQuestionIds);
            if (error) throw error;
          }
        } else if (existingQuizIds.length > 0) {
          const { error } = await supabase
            .from("quizzes").delete().in("id", existingQuizIds);
          if (error) throw error;
        }

        savedModules.push({
          ...module,
          dbId: moduleDbId,
          quizId: savedQuizId,
          sessions: savedSessions,
          quiz: savedQuestions,
        });
      }

      const removedModuleIds = [...existingModuleIds].filter(
        (id) => !keptModuleIds.has(id)
      );
      if (removedModuleIds.length > 0) {
        const { error } = await supabase
          .from("modules").delete().in("id", removedModuleIds);
        if (error) throw error;
      }

      return { courseId: savedCourseId, publish, savedModules };
    },
    onSuccess: ({ courseId: savedId, publish, savedModules }, mode) => {
      queryClient.invalidateQueries({ queryKey: ["instructor-courses"] });
      queryClient.invalidateQueries({ queryKey: ["discover-courses"] });
      setCourseId(savedId);
      setIsPublished(publish);
      if (savedModules.length > 0) setModules(savedModules);
      setLastSavedAt(new Date());
      // Point the URL at the edit route so a refresh resumes this draft
      // instead of starting a new course (without remounting the wizard).
      if (!routeCourseId) {
        window.history.replaceState(
          null,
          "",
          `/dashboard/instructor/courses/${savedId}/edit`
        );
      }
      if (mode === "publish") {
        toast.success("Course published — it's now visible to students");
        navigate("/dashboard/instructor");
      } else if (mode === "save") {
        toast.success("Changes saved");
        navigate("/dashboard/instructor");
      } else {
        toast.success(
          "Draft saved — keep editing, or come back later from your dashboard"
        );
      }
    },
    onError: (error) => {
      console.error(error);
      toast.error(
        error instanceof Error ? error.message : "Failed to save course. Please try again."
      );
    }
  });

  // Module handlers
  const addModule = () => {
    setModules([
      ...modules,
      {
        id: crypto.randomUUID(),
        title: `Module ${modules.length + 1}`,
        description: "",
        sessions: [{ id: crypto.randomUUID(), title: "Session 1", videoUrl: "", duration: 10 }],
        quiz: [],
        passingScore: 65
      }
    ]);
  };

  const removeModule = (index: number) => {
    if (
      modules[index].dbId &&
      !window.confirm(
        `Remove "${modules[index].title}"? Its sessions, quiz, and related student progress will be deleted when you save.`
      )
    ) return;
    if (modules.length > 1) {
      setModules(modules.filter((_, i) => i !== index));
      if (selectedModuleIndex >= modules.length - 1) {
        setSelectedModuleIndex(Math.max(0, modules.length - 2));
      }
    }
  };

  const updateModule = (index: number, field: keyof Module, value: string | number) => {
    const updated = [...modules];
    updated[index] = { ...updated[index], [field]: value };
    setModules(updated);
  };

  // Session handlers
  const addSession = (moduleIndex: number) => {
    const updated = [...modules];
    updated[moduleIndex].sessions.push({
      id: crypto.randomUUID(),
      title: `Session ${updated[moduleIndex].sessions.length + 1}`,
      videoUrl: "",
      duration: 10
    });
    setModules(updated);
  };

  const removeSession = (moduleIndex: number, sessionIndex: number) => {
    const session = modules[moduleIndex].sessions[sessionIndex];
    if (
      session.dbId &&
      !window.confirm(
        `Remove "${session.title}"? Student progress for this session will be deleted when you save.`
      )
    ) return;
    const updated = modules.map((m, i) =>
      i === moduleIndex ? { ...m, sessions: [...m.sessions] } : m
    );
    updated[moduleIndex].sessions = updated[moduleIndex].sessions.filter(
      (_, i) => i !== sessionIndex
    );
    setModules(updated);
  };

  const moveModule = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= modules.length) return;
    const updated = [...modules];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    setModules(updated);
    // Keep the quiz-step selection pointing at the same module.
    if (selectedModuleIndex === index) setSelectedModuleIndex(target);
    else if (selectedModuleIndex === target) setSelectedModuleIndex(index);
  };

  const moveSession = (moduleIndex: number, sessionIndex: number, direction: -1 | 1) => {
    const sessions = modules[moduleIndex].sessions;
    const target = sessionIndex + direction;
    if (target < 0 || target >= sessions.length) return;
    const updated = modules.map((module, i) =>
      i === moduleIndex ? { ...module, sessions: [...module.sessions] } : module
    );
    const list = updated[moduleIndex].sessions;
    [list[sessionIndex], list[target]] = [list[target], list[sessionIndex]];
    setModules(updated);
  };

  const updateSession = (
    moduleIndex: number, 
    sessionIndex: number, 
    field: keyof Session, 
    value: string | number
  ) => {
    const updated = [...modules];
    updated[moduleIndex].sessions[sessionIndex] = {
      ...updated[moduleIndex].sessions[sessionIndex],
      [field]: value
    };
    setModules(updated);
  };

  // Quiz handlers
  const addQuestion = (moduleIndex: number) => {
    const updated = [...modules];
    updated[moduleIndex].quiz.push({
      id: crypto.randomUUID(),
      question: "",
      options: ["", "", "", ""],
      correctAnswer: 0
    });
    setModules(updated);
  };

  const removeQuestion = (moduleIndex: number, questionIndex: number) => {
    const question = modules[moduleIndex].quiz[questionIndex];
    if (
      question.dbId &&
      !window.confirm("Remove this saved quiz question? It will be deleted when you save.")
    ) return;
    const updated = modules.map((m, i) =>
      i === moduleIndex ? { ...m, quiz: [...m.quiz] } : m
    );
    updated[moduleIndex].quiz = updated[moduleIndex].quiz.filter(
      (_, i) => i !== questionIndex
    );
    setModules(updated);
  };

  const updateQuestion = (
    moduleIndex: number,
    questionIndex: number,
    field: string,
    value: string | number | string[]
  ) => {
    const updated = [...modules];
    updated[moduleIndex].quiz[questionIndex] = {
      ...updated[moduleIndex].quiz[questionIndex],
      [field]: value
    };
    setModules(updated);
  };

  const updateQuestionOption = (
    moduleIndex: number,
    questionIndex: number,
    optionIndex: number,
    value: string
  ) => {
    const updated = [...modules];
    const options = [...updated[moduleIndex].quiz[questionIndex].options];
    options[optionIndex] = value;
    updated[moduleIndex].quiz[questionIndex].options = options;
    setModules(updated);
  };

  // Navigation
  const handleNext = () => {
    if (currentStep >= 4) return;
    const validationError = validateStep(currentStep);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setCurrentStep(prev => prev + 1);
  };

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(prev => prev - 1);
    }
  };

  const handleSave = (mode: SaveMode) => {
    const willPublish =
      mode === "publish" || (mode === "save" && isPublished);
    if (willPublish && needsVerificationForPaidPublish) {
      toast.error(verificationMessage, {
        action: {
          label: "Go to verification",
          onClick: () => navigate("/dashboard/instructor?tab=verification"),
        },
      });
      return;
    }
    if (mode === "publish") {
      const validationError = validateCourse();
      if (validationError) {
        toast.error(validationError);
        return;
      }
    }
    if (!title.trim()) {
      toast.error("Give your course a title before saving");
      setCurrentStep(1);
      return;
    }
    saveCourseMutation.mutate(mode);
  };

  const isEditing = !!courseId;
  const savePending = saveCourseMutation.isPending;
  const pendingMode = saveCourseMutation.variables;

  if (loadingCourse) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin text-sprint" />
          <p className="text-muted-foreground">Loading course...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-6">
        <div className="text-center space-y-4">
          <BookOpen className="w-12 h-12 text-muted-foreground mx-auto" />
          <p className="text-foreground font-medium">{loadError}</p>
          <Button variant="sprint" onClick={() => navigate("/dashboard/instructor")}>
            Back to dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-background/80 backdrop-blur-lg border-b border-border">
        <div className="max-w-5xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => navigate("/dashboard/instructor")}
              >
                <ArrowLeft className="w-5 h-5" />
              </Button>
              <div>
                <h1 className="text-xl font-bold text-foreground">
                  {isEditing ? (isPublished ? "Edit Course" : "Edit Draft Course") : "Create New Course"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  Step {currentStep} of {STEPS.length}
                  {isEditing && (isPublished ? " • Published" : " • Draft")}
                  {lastSavedAt &&
                    ` • Saved ${lastSavedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
                </p>
              </div>
            </div>

            {/* Progress */}
            <div className="hidden md:flex items-center gap-2">
              {STEPS.map((step, index) => (
                <div key={step.id} className="flex items-center">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                      currentStep > step.id
                        ? "bg-success text-success-foreground"
                        : currentStep === step.id
                        ? "bg-sprint text-sprint-foreground"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {currentStep > step.id ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      step.id
                    )}
                  </div>
                  {index < STEPS.length - 1 && (
                    <div className={`w-12 h-0.5 mx-1 ${
                      currentStep > step.id ? "bg-success" : "bg-muted"
                    }`} />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-5xl mx-auto px-6 py-8">
        {needsVerificationForPaidPublish && (
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
            <ShieldCheck className="w-5 h-5 text-warning shrink-0" />
            <p className="text-sm text-foreground flex-1">
              <strong>Verification required to publish this paid course.</strong>{" "}
              You can Save Draft and keep editing, or publish it free. To publish
              paid courses (and request payouts), request verification first —
              save your draft before leaving this page.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => navigate("/dashboard/instructor?tab=verification")}
            >
              Go to verification
            </Button>
          </div>
        )}
        <AnimatePresence mode="wait">
          {/* Step 1: Course Details */}
          {currentStep === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-bold text-foreground mb-2">Course Details</h2>
                <p className="text-muted-foreground">
                  Start with the basic information about your course. You can Save Draft at any step and continue later.
                </p>
              </div>

              <div className="grid gap-6">
                <div className="space-y-2">
                  <Label htmlFor="title">Course Title *</Label>
                  <Input
                    id="title"
                    placeholder="e.g., Complete React Developer Course"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="description">Description (required to publish)</Label>
                  <Textarea
                    id="description"
                    placeholder="What will students learn in this course?"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <Label htmlFor="category">Category</Label>
                    <Select value={category} onValueChange={setCategory}>
                      <SelectTrigger id="category">
                        <SelectValue placeholder="Select a category" />
                      </SelectTrigger>
                      <SelectContent>
                        {COURSE_CATEGORIES.map((cat) => (
                          <SelectItem key={cat.value} value={cat.value}>
                            {cat.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="price">Price ($)</Label>
                    <Input
                      id="price"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="49.99 (0 or blank = free)"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="thumbnail">Thumbnail URL</Label>
                  <Input
                    id="thumbnail"
                    type="url"
                    placeholder="https://..."
                    value={thumbnailUrl}
                    onChange={(e) => setThumbnailUrl(e.target.value)}
                  />
                </div>

                <div className="flex items-center justify-between p-4 bg-muted rounded-lg">
                  <div>
                    <Label htmlFor="practical">Practical Course</Label>
                    <p className="text-sm text-muted-foreground">
                      Requires final project submission for completion
                    </p>
                  </div>
                  <Switch
                    id="practical"
                    checked={isPractical}
                    onCheckedChange={setIsPractical}
                  />
                </div>
              </div>
            </motion.div>
          )}

          {/* Step 2: Modules & Sessions */}
          {currentStep === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-bold text-foreground mb-2">Modules & Sessions</h2>
                <p className="text-muted-foreground">
                  Structure your course content into modules and sessions
                </p>
              </div>

              <div className="space-y-4">
                {modules.map((module, moduleIndex) => (
                  <div
                    key={module.id}
                    className="bg-card border border-border rounded-xl p-6"
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-sprint/10 flex items-center justify-center">
                          <BookOpen className="w-4 h-4 text-sprint" />
                        </div>
                        <Input
                          value={module.title}
                          onChange={(e) => updateModule(moduleIndex, "title", e.target.value)}
                          className="font-semibold"
                          placeholder="Module title"
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => moveModule(moduleIndex, -1)}
                          disabled={moduleIndex === 0}
                          aria-label={`Move ${module.title} up`}
                        >
                          <ChevronUp className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => moveModule(moduleIndex, 1)}
                          disabled={moduleIndex === modules.length - 1}
                          aria-label={`Move ${module.title} down`}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </Button>
                        {modules.length > 1 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => removeModule(moduleIndex)}
                            className="text-destructive hover:text-destructive"
                            aria-label={`Remove ${module.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="pl-11 mb-4">
                      <Label htmlFor={`module-description-${module.id}`} className="sr-only">
                        Module description
                      </Label>
                      <Textarea
                        id={`module-description-${module.id}`}
                        value={module.description}
                        onChange={(e) => updateModule(moduleIndex, "description", e.target.value)}
                        placeholder="Module description (optional) — what will students learn here?"
                        rows={2}
                      />
                    </div>

                    <div className="pl-11 space-y-3">
                      {module.sessions.map((session, sessionIndex) => (
                        <div
                          key={session.id}
                          className="flex flex-wrap items-center gap-3 p-3 bg-muted rounded-lg"
                        >
                          <div className="flex flex-col">
                            <button
                              type="button"
                              onClick={() => moveSession(moduleIndex, sessionIndex, -1)}
                              disabled={sessionIndex === 0}
                              aria-label={`Move ${session.title} up`}
                              className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                            >
                              <ChevronUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSession(moduleIndex, sessionIndex, 1)}
                              disabled={sessionIndex === module.sessions.length - 1}
                              aria-label={`Move ${session.title} down`}
                              className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </button>
                          </div>
                          <Video className="w-4 h-4 text-muted-foreground" />
                          <Input
                            value={session.title}
                            onChange={(e) => updateSession(moduleIndex, sessionIndex, "title", e.target.value)}
                            placeholder="Session title"
                            className="flex-1"
                          />
                          <Input
                            type="url"
                            value={session.videoUrl}
                            onChange={(e) => updateSession(moduleIndex, sessionIndex, "videoUrl", e.target.value)}
                            placeholder="Video URL"
                            className="w-48"
                          />
                          <Input
                            type="number"
                            value={session.duration}
                            onChange={(e) => updateSession(moduleIndex, sessionIndex, "duration", parseInt(e.target.value) || 0)}
                            placeholder="Min"
                            className="w-20"
                          />
                          {(
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove ${session.title}`}
                              onClick={() => removeSession(moduleIndex, sessionIndex)}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <X className="w-4 h-4" />
                            </Button>
                          )}
                        </div>
                      ))}

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => addSession(moduleIndex)}
                        className="text-sprint hover:text-sprint"
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        Add Session
                      </Button>
                    </div>
                  </div>
                ))}

                <Button variant="outline" onClick={addModule} className="w-full">
                  <Plus className="w-4 h-4 mr-2" />
                  Add Module
                </Button>
              </div>
            </motion.div>
          )}

          {/* Step 3: Quizzes */}
          {currentStep === 3 && (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-bold text-foreground mb-2">Module Quizzes</h2>
                <p className="text-muted-foreground">
                  Add quiz questions to test student understanding. Quizzes are
                  optional, but every question needs all options filled in.
                </p>
              </div>

              {/* Module selector */}
              <div className="flex gap-2 flex-wrap">
                {modules.map((module, index) => (
                  <Button
                    key={module.id}
                    variant={selectedModuleIndex === index ? "sprint" : "outline"}
                    size="sm"
                    onClick={() => setSelectedModuleIndex(index)}
                  >
                    {module.title}
                    {module.quiz.length > 0 && (
                      <span className="ml-2 px-1.5 py-0.5 rounded-full bg-sprint-foreground/20 text-xs">
                        {module.quiz.length}
                      </span>
                    )}
                  </Button>
                ))}
              </div>

              {/* Passing score for the selected module's quiz */}
              <div className="flex items-center gap-3">
                <Label htmlFor="passingScore">Passing score (%)</Label>
                <Input
                  id="passingScore"
                  type="number"
                  min="1"
                  max="100"
                  className="w-24"
                  value={modules[selectedModuleIndex].passingScore}
                  onChange={(e) =>
                    updateModule(
                      selectedModuleIndex,
                      "passingScore",
                      e.target.value === "" ? 0 : Number(e.target.value)
                    )
                  }
                />
                <span className="text-sm text-muted-foreground">
                  for {modules[selectedModuleIndex].title}
                </span>
              </div>

              {/* Quiz questions for selected module */}
              <div className="space-y-4">
                {modules[selectedModuleIndex].quiz.map((question, qIndex) => (
                  <div
                    key={question.id}
                    className="bg-card border border-border rounded-xl p-6"
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-3 flex-1">
                        <div className="w-8 h-8 rounded-lg bg-warning/10 flex items-center justify-center">
                          <HelpCircle className="w-4 h-4 text-warning" />
                        </div>
                        <Input
                          value={question.question}
                          onChange={(e) => updateQuestion(selectedModuleIndex, qIndex, "question", e.target.value)}
                          placeholder="Enter your question"
                          className="flex-1"
                        />
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => removeQuestion(selectedModuleIndex, qIndex)}
                        className="text-destructive hover:text-destructive ml-2"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>

                    <div className="pl-11 space-y-2">
                      {question.options.map((option, oIndex) => (
                        <div key={oIndex} className="flex items-center gap-3">
                          <button
                            onClick={() => updateQuestion(selectedModuleIndex, qIndex, "correctAnswer", oIndex)}
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${
                              question.correctAnswer === oIndex
                                ? "border-success bg-success text-success-foreground"
                                : "border-border hover:border-muted-foreground"
                            }`}
                          >
                            {question.correctAnswer === oIndex && (
                              <Check className="w-3 h-3" />
                            )}
                          </button>
                          <Input
                            value={option}
                            onChange={(e) => updateQuestionOption(selectedModuleIndex, qIndex, oIndex, e.target.value)}
                            placeholder={`Option ${String.fromCharCode(65 + oIndex)}`}
                            className="flex-1"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <Button
                  variant="outline"
                  onClick={() => addQuestion(selectedModuleIndex)}
                  className="w-full"
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Add Question to {modules[selectedModuleIndex].title}
                </Button>
              </div>
            </motion.div>
          )}

          {/* Step 4: Review */}
          {currentStep === 4 && (
            <motion.div
              key="step4"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-bold text-foreground mb-2">Review & {isPublished ? "Save" : "Publish"}</h2>
                <p className="text-muted-foreground">
                  Review your course before saving
                </p>
              </div>

              <div className="grid gap-6">
                {/* Course summary */}
                <div className="bg-card border border-border rounded-xl p-6">
                  <h3 className="font-semibold text-card-foreground mb-4">Course Details</h3>
                  <dl className="space-y-2">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Title</dt>
                      <dd className="font-medium text-card-foreground">{title}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Category</dt>
                      <dd className="font-medium text-card-foreground">
                        {COURSE_CATEGORIES.find((cat) => cat.value === category)?.label ?? category}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Price</dt>
                      <dd className="font-medium text-sprint">
                        {price.trim() === "" || Number(price) === 0 ? "Free" : `$${Number(price).toFixed(2)}`}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Type</dt>
                      <dd className="font-medium text-card-foreground">
                        {isPractical ? "Practical (Project Required)" : "Standard"}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Modules summary */}
                <div className="bg-card border border-border rounded-xl p-6">
                  <h3 className="font-semibold text-card-foreground mb-4">Content Structure</h3>
                  <div className="space-y-3">
                    {modules.map((module, index) => (
                      <div key={module.id} className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-6 h-6 rounded-full bg-sprint/10 flex items-center justify-center text-xs font-medium text-sprint">
                            {index + 1}
                          </div>
                          <span className="text-card-foreground">{module.title}</span>
                        </div>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground">
                          <span>{module.sessions.length} sessions</span>
                          {module.quiz.length > 0 && (
                            <span className="text-warning">
                              {module.quiz.length} quiz questions ({module.passingScore}% to pass)
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-warning/10 border border-warning/20 rounded-xl p-4">
                  <p className="text-sm text-warning-foreground">
                    {isPublished ? (
                      <>
                        <strong>Save Changes</strong> updates the live course and
                        keeps it published. <strong>Save as Draft</strong>{" "}
                        unpublishes it so students can no longer see it.
                      </>
                    ) : (
                      <>
                        <strong>Save Draft</strong> keeps the course unpublished
                        and visible only to you, so you can continue later from
                        your dashboard. <strong>Publish Course</strong> makes it
                        visible to students right away.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Navigation — Save Draft is available on every step so work can
            be saved along the way and resumed later from the dashboard. */}
        <div className="flex flex-wrap gap-3 justify-between mt-8 pt-6 border-t border-border">
          <Button
            variant="outline"
            onClick={handleBack}
            disabled={currentStep === 1 || savePending}
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>

          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              onClick={() => handleSave("draft")}
              disabled={savePending}
            >
              {savePending && pendingMode === "draft" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Saving draft...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 mr-2" />
                  {isPublished ? "Save as Draft" : "Save Draft"}
                </>
              )}
            </Button>

            {currentStep < 4 ? (
              <>
                {isPublished && (
                  <Button
                    variant="secondary"
                    onClick={() => handleSave("save")}
                    disabled={savePending}
                  >
                    {savePending && pendingMode === "save" ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 mr-2" />
                        Save Changes
                      </>
                    )}
                  </Button>
                )}
                <Button variant="sprint" onClick={handleNext} disabled={savePending}>
                  Next
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </>
            ) : isPublished ? (
              <Button
                variant="sprint"
                onClick={() => handleSave("save")}
                disabled={savePending}
              >
                {savePending && pendingMode === "save" ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 mr-2" />
                    Save Changes
                  </>
                )}
              </Button>
            ) : (
              <Button
                variant="sprint"
                onClick={() => handleSave("publish")}
                disabled={savePending}
              >
                {savePending && pendingMode === "publish" ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Publishing...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 mr-2" />
                    Publish Course
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
