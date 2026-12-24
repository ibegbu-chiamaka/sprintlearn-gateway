import { useState, useEffect } from "react";
import { useNavigate, useSearchParams, useLocation, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import {
  Zap,
  Mail,
  Lock,
  User,
  GraduationCap,
  BookOpen,
  ArrowLeft,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { z } from "zod";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const signupSchema = z.object({
  fullName: z.string().min(2, "Name must be at least 2 characters").max(100, "Name is too long"),
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(["student", "instructor"]),
});

const emailSchema = z.string().email("Please enter a valid email address");

type AuthView = "login" | "signup" | "forgot" | "reset";

export default function Auth() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile, isAdmin, loading: authLoading, signIn, signUp, resetPassword, resendVerification } =
    useAuth();

  const isResetPath = location.pathname.includes("reset-password");

  const [view, setView] = useState<AuthView>(() => {
    if (isResetPath) return "reset";
    const mode = searchParams.get("mode");
    if (mode === "signup" || mode === "forgot") return mode;
    return "login";
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [selectedRole, setSelectedRole] = useState<"student" | "instructor">(
    searchParams.get("role") === "instructor" ? "instructor" : "student"
  );
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);

  const isLogin = view === "login";

  // Keep the form in sync when the URL changes (e.g. navbar links to
  // /auth?mode=signup&role=instructor while this page is already mounted).
  useEffect(() => {
    if (isResetPath) {
      setView("reset");
    } else {
      const mode = searchParams.get("mode");
      if (mode === "signup" || mode === "forgot" || mode === "login") {
        setView(mode);
      }
    }
    const role = searchParams.get("role");
    if (role === "student" || role === "instructor") {
      setSelectedRole(role);
    }
  }, [searchParams, isResetPath]);

  // Redirect if already logged in — but never away from the reset-password
  // form, where the recovery link itself creates a session.
  useEffect(() => {
    if (view === "reset" || view === "forgot") return;
    if (user && profile) {
      const redirectPath = isAdmin
        ? "/admin"
        : profile.role === "instructor"
          ? "/dashboard/instructor"
          : "/dashboard/student";
      navigate(redirectPath);
    }
  }, [user, profile, isAdmin, navigate, view]);

  const switchView = (next: Exclude<AuthView, "reset">) => {
    setView(next);
    setError(null);
    setSuccess(null);
    const params = new URLSearchParams(searchParams);
    params.set("mode", next);
    setSearchParams(params, { replace: true });
  };

  const handleResendVerification = async () => {
    setError(null);
    setSuccess(null);
    const validation = emailSchema.safeParse(email.trim());
    if (!validation.success) {
      setError("Enter your email address above, then resend the verification email.");
      return;
    }
    setResending(true);
    try {
      const { error } = await resendVerification(email.trim());
      if (error) {
        setError(error.message);
      } else {
        setSuccess("Verification email sent. Check your inbox (and spam folder) for the link.");
      }
    } catch {
      setError("Could not resend the verification email. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      if (view === "forgot") {
        const validation = emailSchema.safeParse(email.trim());
        if (!validation.success) {
          setError(validation.error.errors[0].message);
          return;
        }
        const { error } = await resetPassword(email.trim());
        if (error) {
          setError(error.message);
        } else {
          setSuccess(
            "If an account exists for that email, we've sent a password reset link. Check your inbox."
          );
        }
        return;
      }

      if (view === "reset") {
        if (newPassword.length < 6) {
          setError("Password must be at least 6 characters");
          return;
        }
        if (newPassword !== confirmPassword) {
          setError("Passwords do not match");
          return;
        }
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) {
          setError(
            error.message.toLowerCase().includes("session")
              ? "This reset link is invalid or has expired. Request a new one from the sign-in page."
              : error.message
          );
          return;
        }
        setSuccess("Password updated successfully. Redirecting...");
        setNewPassword("");
        setConfirmPassword("");
        const redirectPath = profile
          ? profile.role === "instructor"
            ? "/dashboard/instructor"
            : "/dashboard/student"
          : "/auth?mode=login";
        setTimeout(() => navigate(redirectPath), 800);
        return;
      }

      if (isLogin) {
        const validation = loginSchema.safeParse({ email, password });
        if (!validation.success) {
          setError(validation.error.errors[0].message);
          return;
        }

        const { error } = await signIn(email, password);
        if (error) {
          if (error.message.includes("Invalid login credentials")) {
            setError("Invalid email or password. Please try again.");
          } else if (
            error.message.toLowerCase().includes("email not confirmed") ||
            error.message.toLowerCase().includes("not confirmed")
          ) {
            setNeedsVerification(true);
            setError("Please verify your email before signing in. You can resend the verification email below.");
          } else {
            setError(error.message);
          }
        }
        // On success the effect above redirects once the profile loads.
      } else {
        const validation = signupSchema.safeParse({
          fullName,
          email,
          password,
          role: selectedRole,
        });
        if (!validation.success) {
          setError(validation.error.errors[0].message);
          return;
        }

        const { error, session } = await signUp(email, password, fullName, selectedRole);
        if (error) {
          if (error.message.includes("User already registered")) {
            setError("An account with this email already exists. Try logging in.");
          } else {
            setError(error.message);
          }
        } else if (session) {
          // Email confirmation is off: already signed in, the effect above
          // redirects to the dashboard as soon as the profile loads.
          setSuccess("Account created. Redirecting to your dashboard...");
        } else {
          setNeedsVerification(true);
          setSuccess(
            "Account created. Check your email to verify your account before signing in."
          );
        }
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const heading =
    view === "login"
      ? "Welcome back"
      : view === "signup"
        ? "Create your account"
        : view === "forgot"
          ? "Reset your password"
          : "Set a new password";

  const subheading =
    view === "login"
      ? "Sign in to continue your learning journey"
      : view === "signup"
        ? "Join thousands of learners and instructors"
        : view === "forgot"
          ? "Enter your email and we'll send you a reset link"
          : "Choose a new password for your account";

  const submitLabel =
    view === "login"
      ? "Sign In"
      : view === "signup"
        ? "Create Account"
        : view === "forgot"
          ? "Send Reset Link"
          : "Set New Password";

  const loadingLabel =
    view === "login"
      ? "Signing in..."
      : view === "signup"
        ? "Creating account..."
        : view === "forgot"
          ? "Sending reset link..."
          : "Updating password...";

  return (
    <div className="min-h-screen flex">
      {/* Left Panel - Form */}
      <div className="w-full lg:w-1/2 flex flex-col justify-center px-8 py-12 lg:px-16">
        <div className="max-w-md mx-auto w-full">
          {/* Back to Home */}
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mb-8"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>

          {/* Logo */}
          <div className="flex items-center gap-2 mb-8">
            <div className="w-10 h-10 rounded-xl bg-gradient-sprint flex items-center justify-center">
              <Zap className="w-6 h-6 text-sprint-foreground" />
            </div>
            <span className="text-2xl font-bold text-foreground">
              Skill<span className="text-sprint">Sprint</span>
            </span>
          </div>

          {/* Header */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
          >
            <h1 className="text-3xl font-bold text-foreground mb-2">{heading}</h1>
            <p className="text-muted-foreground mb-8">{subheading}</p>
          </motion.div>

          {/* Success Message */}
          {success && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center gap-2 p-4 rounded-lg mb-6 bg-success/10 border border-success/20 text-success"
            >
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span className="text-sm">{success}</span>
            </motion.div>
          )}

          {/* Error Message */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center gap-2 p-4 rounded-lg mb-6 bg-destructive/10 border border-destructive/20 text-destructive"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span className="text-sm">{error}</span>
            </motion.div>
          )}

          {/* Expired/invalid reset link: no recovery session present */}
          {view === "reset" && !authLoading && !user && (
            <div className="flex items-center gap-2 p-4 rounded-lg mb-6 bg-warning/10 border border-warning/20 text-warning-foreground">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span className="text-sm">
                This reset link looks invalid or expired.{" "}
                <button
                  type="button"
                  onClick={() => navigate("/auth?mode=forgot")}
                  className="font-medium underline"
                >
                  Request a new reset link
                </button>
                .
              </span>
            </div>
          )}

          {/* Role Selection - Signup Only */}
          {view === "signup" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-6">
              <Label className="text-sm font-medium mb-3 block">I want to...</Label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedRole("student")}
                  className={`p-4 rounded-xl border-2 transition-all ${
                    selectedRole === "student"
                      ? "border-sprint bg-sprint/5"
                      : "border-border hover:border-sprint/50"
                  }`}
                >
                  <GraduationCap
                    className={`w-6 h-6 mx-auto mb-2 ${
                      selectedRole === "student" ? "text-sprint" : "text-muted-foreground"
                    }`}
                  />
                  <span
                    className={`font-medium ${
                      selectedRole === "student" ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    Learn
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRole("instructor")}
                  className={`p-4 rounded-xl border-2 transition-all ${
                    selectedRole === "instructor"
                      ? "border-sprint bg-sprint/5"
                      : "border-border hover:border-sprint/50"
                  }`}
                >
                  <BookOpen
                    className={`w-6 h-6 mx-auto mb-2 ${
                      selectedRole === "instructor" ? "text-sprint" : "text-muted-foreground"
                    }`}
                  />
                  <span
                    className={`font-medium ${
                      selectedRole === "instructor" ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    Teach
                  </span>
                </button>
              </div>
            </motion.div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {view === "signup" && (
              <div>
                <Label htmlFor="fullName">Full Name</Label>
                <div className="relative mt-1">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    id="fullName"
                    type="text"
                    placeholder="John Doe"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>
            )}

            {view !== "reset" && (
              <div>
                <Label htmlFor="email">Email</Label>
                <div className="relative mt-1">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>
            )}

            {(view === "login" || view === "signup") && (
              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  {view === "login" && (
                    <button
                      type="button"
                      onClick={() => switchView("forgot")}
                      className="text-sm text-sprint font-medium hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative mt-1">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>
            )}

            {view === "reset" && (
              <>
                <div>
                  <Label htmlFor="newPassword">New Password</Label>
                  <div className="relative mt-1">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="newPassword"
                      type="password"
                      placeholder="••••••••"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="pl-10"
                      required
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="confirmPassword">Confirm New Password</Label>
                  <div className="relative mt-1">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="confirmPassword"
                      type="password"
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="pl-10"
                      required
                    />
                  </div>
                </div>
              </>
            )}

            <Button type="submit" variant="sprint" size="lg" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {loadingLabel}
                </>
              ) : (
                submitLabel
              )}
            </Button>

            {/* Resend verification: always available on login, and after a
                signup / unconfirmed-email error on the other views. */}
            {(view === "login" || needsVerification) && view !== "reset" && view !== "forgot" && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                onClick={handleResendVerification}
                disabled={resending}
              >
                {resending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending verification email...
                  </>
                ) : (
                  "Resend verification email"
                )}
              </Button>
            )}
          </form>

          {/* Toggle / back links */}
          {view === "forgot" ? (
            <p className="text-center mt-6 text-muted-foreground">
              Remembered your password?{" "}
              <button
                type="button"
                onClick={() => switchView("login")}
                className="text-sprint font-medium hover:underline"
              >
                Sign in
              </button>
            </p>
          ) : view === "reset" ? (
            <p className="text-center mt-6 text-muted-foreground">
              <button
                type="button"
                onClick={() => navigate("/auth?mode=login")}
                className="text-sprint font-medium hover:underline"
              >
                Back to sign in
              </button>
            </p>
          ) : (
            <p className="text-center mt-6 text-muted-foreground">
              {isLogin ? "Don't have an account?" : "Already have an account?"}{" "}
              <button
                type="button"
                onClick={() => switchView(isLogin ? "signup" : "login")}
                className="text-sprint font-medium hover:underline"
              >
                {isLogin ? "Sign up" : "Sign in"}
              </button>
            </p>
          )}
        </div>
      </div>

      {/* Right Panel - Visual */}
      <div className="hidden lg:flex w-1/2 bg-gradient-navy items-center justify-center relative overflow-hidden">
        {/* Decorative elements */}
        <div className="absolute inset-0">
          <motion.div
            className="absolute top-20 right-20 w-64 h-64 bg-sprint/20 rounded-full blur-3xl"
            animate={{
              scale: [1, 1.2, 1],
              opacity: [0.3, 0.5, 0.3],
            }}
            transition={{ duration: 4, repeat: Infinity }}
          />
          <motion.div
            className="absolute bottom-20 left-20 w-80 h-80 bg-sprint/10 rounded-full blur-3xl"
            animate={{
              scale: [1.2, 1, 1.2],
              opacity: [0.3, 0.5, 0.3],
            }}
            transition={{ duration: 5, repeat: Infinity }}
          />
        </div>

        <div className="relative z-10 text-center px-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
          >
            <h2 className="text-4xl font-bold text-primary-foreground mb-4">
              Sprint to <span className="text-gradient-sprint">Success</span>
            </h2>
            <p className="text-primary-foreground/80 text-lg max-w-md mx-auto">
              {view === "login"
                ? "Continue where you left off and keep building your skills."
                : view === "forgot" || view === "reset"
                  ? "A quick reset and you'll be back to learning in no time."
                  : selectedRole === "instructor"
                    ? "Share your expertise with thousands of eager learners."
                    : "Join a community of learners achieving their goals faster."}
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
