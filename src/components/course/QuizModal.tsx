import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  X,
  CheckCircle,
  XCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Trophy,
  Loader2,
  HelpCircle
} from "lucide-react";
import { toast } from "sonner";

interface Quiz {
  id: string;
  title: string;
  passing_score: number | null;
}

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correct_answer: number;
  order_index: number;
}

interface QuizModalProps {
  quiz: Quiz;
  onComplete: (passed: boolean) => void;
  onClose: () => void;
}

export default function QuizModal({ quiz, onComplete, onClose }: QuizModalProps) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const passingScore = quiz.passing_score ?? 65;

  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [showResults, setShowResults] = useState(false);
  const [score, setScore] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Reset if a different quiz is opened in this modal instance.
  useEffect(() => {
    setCurrentQuestionIndex(0);
    setAnswers({});
    setShowResults(false);
    setScore(0);
    setSubmitError(null);
  }, [quiz.id]);

  // Fetch quiz questions.
  // NOTE: correct answers are still sent to the client for now; moving
  // grading server-side is tracked separately.
  const {
    data: questions,
    isLoading,
    isError,
    error: questionsError,
    refetch
  } = useQuery({
    queryKey: ["quiz-questions", quiz.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quiz_questions")
        .select("*")
        .eq("quiz_id", quiz.id)
        .order("order_index");

      if (error) throw error;
      return data
        .map((q) => ({
          ...q,
          options: Array.isArray(q.options)
            ? (q.options as unknown[]).filter(
                (o): o is string => typeof o === "string"
              )
            : []
        }))
        .filter((q) => q.options.length > 0) as QuizQuestion[];
    }
  });

  // Submit quiz attempt mutation. Results are only shown after this succeeds,
  // so a failed save never claims the next module was unlocked.
  const submitAttemptMutation = useMutation({
    mutationFn: async ({
      score: attemptScore,
      passed,
      answers: attemptAnswers
    }: {
      score: number;
      passed: boolean;
      answers: Record<string, number>;
    }) => {
      if (!profile?.id) throw new Error("You need to be signed in to submit this quiz.");

      const { error } = await supabase.from("quiz_attempts").insert({
        quiz_id: quiz.id,
        user_id: profile.id,
        score: attemptScore,
        passed,
        answers: attemptAnswers
      });

      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["quiz-attempts"] });
    }
  });

  const handleAnswer = (questionId: string, answerIndex: number) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: answerIndex
    }));
  };

  const handleNext = () => {
    if (questions && currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex((prev) => prev + 1);
    }
  };

  const handlePrevious = () => {
    setCurrentQuestionIndex((prev) => Math.max(0, prev - 1));
  };

  const handleSubmit = async () => {
    if (!questions || questions.length === 0 || submitAttemptMutation.isPending) return;

    let correct = 0;
    questions.forEach((q) => {
      if (answers[q.id] === q.correct_answer) {
        correct++;
      }
    });

    const calculatedScore = Math.round((correct / questions.length) * 100);
    const passed = calculatedScore >= passingScore;

    setSubmitError(null);
    try {
      await submitAttemptMutation.mutateAsync({
        score: calculatedScore,
        passed,
        answers
      });
      // Only reveal the result (and any "unlocked" messaging) once the
      // attempt has actually been saved.
      setScore(calculatedScore);
      setShowResults(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Something went wrong saving your attempt.";
      setSubmitError(
        `Your answers couldn't be saved, so this attempt doesn't count yet. ${message} Please try submitting again.`
      );
      toast.error(`Failed to submit quiz: ${message}`);
    }
  };

  const handleRetry = () => {
    setAnswers({});
    setCurrentQuestionIndex(0);
    setShowResults(false);
    setScore(0);
    setSubmitError(null);
  };

  const handleContinue = () => {
    onComplete(score >= passingScore);
  };

  const shell = (children: React.ReactNode) => (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/80 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="bg-card rounded-2xl shadow-elegant w-full max-w-2xl max-h-[90vh] overflow-y-auto"
      >
        {children}
      </motion.div>
    </motion.div>
  );

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/80 backdrop-blur-sm">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sprint" />
      </div>
    );
  }

  if (isError) {
    return shell(
      <div className="p-8 text-center">
        <AlertTriangle className="w-12 h-12 text-destructive mx-auto mb-4" />
        <h3 className="text-xl font-bold text-card-foreground mb-2">
          Couldn't load this quiz
        </h3>
        <p className="text-muted-foreground mb-6">
          {questionsError instanceof Error
            ? questionsError.message
            : "Something went wrong while loading the questions."}
        </p>
        <div className="flex justify-center gap-4">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button variant="sprint" onClick={() => refetch()}>
            <RotateCcw className="w-4 h-4 mr-2" />
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (!questions || questions.length === 0) {
    return shell(
      <div className="p-8 text-center">
        <HelpCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
        <h3 className="text-xl font-bold text-card-foreground mb-2">
          No questions yet
        </h3>
        <p className="text-muted-foreground mb-6">
          Your instructor hasn't added any questions to "{quiz.title}" yet, so
          there's nothing to submit. Check back later.
        </p>
        <Button variant="sprint" onClick={onClose}>
          Back to course
        </Button>
      </div>
    );
  }

  const safeIndex = Math.min(currentQuestionIndex, questions.length - 1);
  const currentQuestion = questions[safeIndex];
  const progressPercent = ((safeIndex + 1) / questions.length) * 100;
  const passed = score >= passingScore;
  const allAnswered = questions.every((q) => answers[q.id] !== undefined);
  const submitting = submitAttemptMutation.isPending;

  return shell(
    !showResults ? (
      <>
        {/* Header */}
        <div className="p-6 border-b border-border">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-card-foreground">{quiz.title}</h2>
            <button
              onClick={onClose}
              disabled={submitting}
              aria-label="Close quiz"
              className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="flex items-center gap-4">
            <Progress value={progressPercent} className="flex-1 h-2" />
            <span className="text-sm text-muted-foreground">
              {safeIndex + 1} / {questions.length}
            </span>
          </div>
        </div>

        {/* Question */}
        <div className="p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentQuestion.id}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.2 }}
            >
              <p className="text-lg font-medium text-card-foreground mb-6">
                {currentQuestion.question}
              </p>

              <div className="space-y-3">
                {currentQuestion.options.map((option, index) => (
                  <button
                    key={index}
                    onClick={() => handleAnswer(currentQuestion.id, index)}
                    className={`w-full p-4 rounded-xl border-2 text-left transition-all ${
                      answers[currentQuestion.id] === index
                        ? "border-sprint bg-sprint/10 text-foreground"
                        : "border-border hover:border-muted-foreground/50 text-card-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                          answers[currentQuestion.id] === index
                            ? "bg-sprint text-sprint-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {String.fromCharCode(65 + index)}
                      </div>
                      <span>{option}</span>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          </AnimatePresence>

          {submitError && (
            <div
              role="alert"
              className="mt-6 flex items-start gap-3 p-4 rounded-xl bg-destructive/10 text-destructive"
            >
              <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <p className="text-sm">{submitError}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-border flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            Passing score: {passingScore}%
          </p>

          <div className="flex items-center gap-3">
            {safeIndex > 0 && (
              <Button variant="outline" onClick={handlePrevious} disabled={submitting}>
                <ChevronLeft className="w-4 h-4 mr-2" />
                Previous
              </Button>
            )}
            {safeIndex < questions.length - 1 ? (
              <Button
                variant="sprint"
                onClick={handleNext}
                disabled={answers[currentQuestion.id] === undefined}
              >
                Next Question
                <ChevronRight className="w-4 h-4 ml-2" />
              </Button>
            ) : (
              <Button
                variant="sprint"
                onClick={handleSubmit}
                disabled={!allAnswered || submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Submitting...
                  </>
                ) : submitError ? (
                  "Retry submission"
                ) : (
                  "Submit Quiz"
                )}
              </Button>
            )}
          </div>
        </div>
      </>
    ) : (
      /* Results — only reached after the attempt was saved successfully */
      <div className="p-8 text-center">
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", duration: 0.5 }}
          className={`w-24 h-24 rounded-full mx-auto mb-6 flex items-center justify-center ${
            passed ? "bg-success" : "bg-destructive"
          }`}
        >
          {passed ? (
            <Trophy className="w-12 h-12 text-success-foreground" />
          ) : (
            <XCircle className="w-12 h-12 text-destructive-foreground" />
          )}
        </motion.div>

        <h3 className="text-2xl font-bold text-card-foreground mb-2">
          {passed ? "Congratulations!" : "Not quite there..."}
        </h3>

        <p className="text-muted-foreground mb-6">
          {passed
            ? "You've passed the quiz!"
            : `You need ${passingScore}% to pass. Keep learning!`}
        </p>

        <div
          className={`inline-flex items-center gap-2 px-6 py-3 rounded-full text-lg font-bold mb-8 ${
            passed ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
          }`}
        >
          Score: {score}%
        </div>

        {/* Answer review */}
        <div className="text-left space-y-3 mb-8">
          {questions.map((q, i) => {
            const chosen = answers[q.id];
            const isCorrect = chosen === q.correct_answer;
            return (
              <div
                key={q.id}
                className={`p-4 rounded-xl border ${
                  isCorrect ? "border-success/40 bg-success/5" : "border-destructive/40 bg-destructive/5"
                }`}
              >
                <div className="flex items-start gap-3">
                  {isCorrect ? (
                    <CheckCircle className="w-5 h-5 text-success flex-shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                  )}
                  <div className="text-sm">
                    <p className="font-medium text-card-foreground">
                      {i + 1}. {q.question}
                    </p>
                    <p className="text-muted-foreground mt-1">
                      Your answer:{" "}
                      {chosen !== undefined ? q.options[chosen] : "No answer"}
                    </p>
                    {!isCorrect && (
                      <p className="text-muted-foreground">
                        Correct answer: {q.options[q.correct_answer]}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex justify-center gap-4">
          {!passed && (
            <Button variant="outline" onClick={handleRetry}>
              <RotateCcw className="w-4 h-4 mr-2" />
              Try Again
            </Button>
          )}
          <Button variant="sprint" onClick={handleContinue}>
            {passed ? "Continue Learning" : "Review Material"}
          </Button>
        </div>
      </div>
    )
  );
}
