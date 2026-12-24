import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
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
  Save
} from "lucide-react";
import { toast } from "sonner";

interface Module {
  id: string;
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
  title: string;
  videoUrl: string;
  duration: number;
}

interface QuizQuestion {
  id: string;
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

export default function CourseBuilderWizard() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const [currentStep, setCurrentStep] = useState(1);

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

  // Create course mutation. `publish` decides is_published; on any failure
  // after the course row exists we best-effort delete it (children cascade)
  // so retrying never creates a duplicate half-built course.
  const createCourseMutation = useMutation({
    mutationFn: async (publish: boolean) => {
      if (!profile?.id) throw new Error("Not authenticated");

      const validationError = validateCourse();
      if (validationError) throw new Error(validationError);

      let createdCourseId: string | null = null;

      try {
        // 1. Create course
        const { data: courseData, error: courseError } = await supabase
          .from("courses")
          .insert({
            title: title.trim(),
            description: description.trim(),
            price: price.trim() === "" ? 0 : Number(price),
            category,
            is_practical: isPractical,
            thumbnail_url: thumbnailUrl.trim() || null,
            instructor_id: profile.id,
            is_published: publish
          })
          .select()
          .single();

        if (courseError) throw courseError;
        createdCourseId = courseData.id;

        // 2. Create modules, sessions, quizzes, and questions
        for (let i = 0; i < modules.length; i++) {
          const module = modules[i];

          const { data: moduleData, error: moduleError } = await supabase
            .from("modules")
            .insert({
              course_id: courseData.id,
              title: module.title.trim(),
              description: module.description.trim() || null,
              order_index: i
            })
            .select()
            .single();

          if (moduleError) throw moduleError;

          for (let j = 0; j < module.sessions.length; j++) {
            const session = module.sessions[j];

            const { error: sessionError } = await supabase
              .from("sessions")
              .insert({
                module_id: moduleData.id,
                title: session.title.trim(),
                video_url: session.videoUrl.trim() || null,
                duration_minutes: session.duration || null,
                order_index: j
              });

            if (sessionError) throw sessionError;
          }

          if (module.quiz.length > 0) {
            const { data: quizData, error: quizError } = await supabase
              .from("quizzes")
              .insert({
                module_id: moduleData.id,
                title: `${module.title.trim()} Quiz`,
                passing_score: module.passingScore
              })
              .select()
              .single();

            if (quizError) throw quizError;

            for (let k = 0; k < module.quiz.length; k++) {
              const question = module.quiz[k];

              const { error: questionError } = await supabase
                .from("quiz_questions")
                .insert({
                  quiz_id: quizData.id,
                  question: question.question.trim(),
                  options: question.options.map((option) => option.trim()),
                  correct_answer: question.correctAnswer,
                  order_index: k
                });

              if (questionError) throw questionError;
            }
          }
        }

        return courseData;
      } catch (error) {
        if (createdCourseId) {
          const { error: rollbackError } = await supabase
            .from("courses")
            .delete()
            .eq("id", createdCourseId);
          if (rollbackError) {
            console.error("Failed to roll back partially-created course:", rollbackError);
            throw new Error(
              "Course creation failed partway and the incomplete draft could not be removed automatically. " +
                "Check your instructor dashboard to edit or delete the draft before retrying, so you don't create a duplicate."
            );
          }
        }
        throw error;
      }
    },
    onSuccess: (_data, publish) => {
      queryClient.invalidateQueries({ queryKey: ["instructor-courses"] });
      toast.success(
        publish
          ? "Course published — it's now visible to students"
          : "Draft saved — publish it from your dashboard when you're ready"
      );
      navigate("/dashboard/instructor");
    },
    onError: (error) => {
      console.error(error);
      toast.error(
        error instanceof Error ? error.message : "Failed to create course. Please try again."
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
    const updated = [...modules];
    if (updated[moduleIndex].sessions.length > 1) {
      updated[moduleIndex].sessions = updated[moduleIndex].sessions.filter(
        (_, i) => i !== sessionIndex
      );
      setModules(updated);
    }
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
    const updated = [...modules];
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

  const handleSave = (publish: boolean) => {
    const validationError = validateCourse();
    if (validationError) {
      toast.error(validationError);
      return;
    }
    createCourseMutation.mutate(publish);
  };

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
                <h1 className="text-xl font-bold text-foreground">Create New Course</h1>
                <p className="text-sm text-muted-foreground">
                  Step {currentStep} of {STEPS.length}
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
                  Start with the basic information about your course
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
                  <Label htmlFor="description">Description *</Label>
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
                          {module.sessions.length > 1 && (
                            <Button
                              variant="ghost"
                              size="icon"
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
                <h2 className="text-2xl font-bold text-foreground mb-2">Review & Publish</h2>
                <p className="text-muted-foreground">
                  Review your course before publishing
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
                    <strong>Save Draft</strong> keeps the course unpublished and
                    visible only to you. <strong>Publish Course</strong> makes it
                    visible to students right away. Either way you can change
                    its visibility later from your dashboard.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Navigation */}
        <div className="flex justify-between mt-8 pt-6 border-t border-border">
          <Button
            variant="outline"
            onClick={handleBack}
            disabled={currentStep === 1}
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>

          {currentStep < 4 ? (
            <Button variant="sprint" onClick={handleNext}>
              Next
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          ) : (
            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => handleSave(false)}
                disabled={createCourseMutation.isPending}
              >
                {createCourseMutation.isPending &&
                createCourseMutation.variables === false ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving draft...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    Save Draft
                  </>
                )}
              </Button>
              <Button
                variant="sprint"
                onClick={() => handleSave(true)}
                disabled={createCourseMutation.isPending}
              >
                {createCourseMutation.isPending &&
                createCourseMutation.variables === true ? (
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
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
