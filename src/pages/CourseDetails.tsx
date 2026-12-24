import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { notifyCourseEnrollment } from "@/lib/notifications";
import { handleThumbnailError } from "@/components/landing/FeaturedCourses";
import { ArrowLeft, BadgeCheck, BookOpen, Clock, HelpCircle, Loader2, PlayCircle, Wrench, Zap } from "lucide-react";

interface SessionOutline { id: string; module_id: string; title: string; duration_minutes: number | null; order_index: number; }
interface ModuleOutline {
  id: string; title: string; description: string | null; order_index: number;
  sessions: SessionOutline[]; hasQuiz: boolean;
}
interface CourseDetail {
  id: string; title: string; description: string | null; thumbnail_url: string | null;
  price: number | null; is_practical: boolean | null; is_published: boolean | null;
  category: string | null; instructor_id: string; created_at: string | null;
  instructor: { full_name: string | null; is_verified_expert: boolean | null } | null;
  modules: ModuleOutline[];
}

export default function CourseDetails() {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();

  const { data: course, isLoading, isError, error } = useQuery({
    queryKey: ["course-details", courseId],
    enabled: !!courseId,
    queryFn: async (): Promise<CourseDetail | null> => {
      // RLS decides visibility: published courses for everyone, plus the
      // instructor's own / admin-visible drafts.
      const { data: courseData, error: courseError } = await supabase
        .from("courses")
        .select(`*, instructor:profiles!courses_instructor_id_fkey(full_name, is_verified_expert)`)
        .eq("id", courseId as string)
        .maybeSingle();
      if (courseError) throw courseError;
      if (!courseData) return null;

      const { data: modulesData, error: modulesError } = await supabase
        .from("modules")
        .select("id, title, description, order_index")
        .eq("course_id", courseData.id)
        .order("order_index");
      if (modulesError) throw modulesError;

      const moduleIds = (modulesData || []).map((m) => m.id);
      let sessions: SessionOutline[] = [];
      let quizModuleIds = new Set<string>();
      if (moduleIds.length > 0) {
        // Outline only: titles/durations, no video URLs, no quiz questions/answers.
        const { data: sessionsData, error: sessionsError } = await supabase
          .from("sessions")
          .select("id, module_id, title, duration_minutes, order_index")
          .in("module_id", moduleIds)
          .order("order_index");
        if (sessionsError) throw sessionsError;
        sessions = sessionsData || [];

        const { data: quizzesData } = await supabase
          .from("quizzes")
          .select("id, module_id")
          .in("module_id", moduleIds);
        quizModuleIds = new Set((quizzesData || []).map((q) => q.module_id));
      }

      return {
        ...courseData,
        modules: (modulesData || []).map((m) => ({
          ...m,
          sessions: sessions.filter((s) => s.module_id === m.id),
          hasQuiz: quizModuleIds.has(m.id),
        })),
      } as CourseDetail;
    },
  });

  const { data: isEnrolled } = useQuery({
    queryKey: ["my-enrollment", courseId, profile?.id],
    enabled: !!courseId && !!profile?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("enrollments")
        .select("id")
        .eq("course_id", courseId as string)
        .eq("user_id", profile?.id as string)
        .maybeSingle();
      return !!data;
    },
  });

  const enrollMutation = useMutation({
    mutationFn: async (c: CourseDetail) => {
      if (!profile?.id) throw new Error("You need to log in before enrolling.");
      if (c.price && c.price > 0) throw new Error("Checkout for paid courses is coming in the payment phase.");
      const { error } = await supabase.from("enrollments").insert({ course_id: c.id, user_id: profile.id });
      if (error) throw error;
      return c;
    },
    onSuccess: (c) => {
      queryClient.invalidateQueries({ queryKey: ["my-enrollment", courseId] });
      queryClient.invalidateQueries({ queryKey: ["my-enrollments"] });
      queryClient.invalidateQueries({ queryKey: ["discover-courses"] });
      toast.success(`Enrolled in "${c.title}"!`);
      if (profile?.email) {
        void notifyCourseEnrollment(profile.email, profile.full_name ?? undefined, c.id, c.title, c.instructor?.full_name ?? undefined).catch(() => undefined);
      }
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to enroll. Please try again."),
  });

  const handleEnroll = () => {
    if (!course) return;
    if (!user) {
      toast.info("Log in to enroll in this course.");
      navigate("/auth?mode=login");
      return;
    }
    if (course.price && course.price > 0) {
      toast.info("Checkout for paid courses is coming soon in the payment phase. You can't be enrolled for free in the meantime.");
      return;
    }
    enrollMutation.mutate(course);
  };

  const totalSessions = course?.modules.reduce((n, m) => n + m.sessions.length, 0) ?? 0;
  const totalMinutes = course?.modules.reduce(
    (n, m) => n + m.sessions.reduce((s, sess) => s + (sess.duration_minutes || 0), 0), 0) ?? 0;
  const isPaid = !!course?.price && course.price > 0;
  const isOwnCourse = !!profile?.id && course?.instructor_id === profile.id;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-24 pb-16">
        <div className="container px-4 max-w-5xl">
          <Link to="/courses" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-6">
            <ArrowLeft className="w-4 h-4" /> Back to courses
          </Link>

          {isLoading ? (
            <div className="flex items-center justify-center py-24"><Loader2 className="w-8 h-8 animate-spin text-sprint" /></div>
          ) : isError ? (
            <div className="text-center py-20 bg-muted rounded-xl">
              <BookOpen className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
              <h1 className="text-2xl font-semibold text-foreground mb-2">Couldn&apos;t load this course</h1>
              <p className="text-muted-foreground mb-6">{error instanceof Error ? error.message : "Please try again in a moment."}</p>
              <Link to="/courses"><Button variant="sprint">Browse courses</Button></Link>
            </div>
          ) : !course ? (
            <div className="text-center py-20 bg-muted rounded-xl">
              <BookOpen className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
              <h1 className="text-2xl font-semibold text-foreground mb-2">Course not found</h1>
              <p className="text-muted-foreground mb-6">This course doesn&apos;t exist, isn&apos;t published yet, or you don&apos;t have access to it.</p>
              <Link to="/courses"><Button variant="sprint">Browse courses</Button></Link>
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-3 gap-8">
                <div className="md:col-span-2 space-y-6">
                  <div>
                    <div className="flex flex-wrap gap-2 mb-3">
                      {course.category && course.category !== "general" && (
                        <span className="px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium capitalize">{course.category}</span>
                      )}
                      {course.is_practical && (
                        <span className="px-2 py-1 rounded-full bg-sprint text-sprint-foreground text-xs font-medium inline-flex items-center gap-1"><Wrench className="w-3 h-3" /> Practical</span>
                      )}
                      {!course.is_published && (
                        <span className="px-2 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">Draft preview</span>
                      )}
                    </div>
                    <h1 className="text-3xl md:text-4xl font-bold text-foreground mb-3">{course.title}</h1>
                    <p className="text-muted-foreground flex items-center gap-1.5">
                      by {course.instructor?.full_name || "Instructor"}
                      {course.instructor?.is_verified_expert && (
                        <span className="inline-flex items-center gap-1 text-sprint text-sm font-medium" title="Verified expert">
                          <BadgeCheck className="w-4 h-4" /> Verified expert
                        </span>
                      )}
                    </p>
                  </div>

                  <img
                    src={course.thumbnail_url || "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&h=450&fit=crop"}
                    alt={course.title}
                    className="w-full aspect-video object-cover rounded-xl border border-border"
                    onError={handleThumbnailError}
                  />

                  <section>
                    <h2 className="text-xl font-semibold text-foreground mb-2">About this course</h2>
                    <p className="text-muted-foreground whitespace-pre-line">{course.description || "No description available yet."}</p>
                  </section>

                  <section>
                    <h2 className="text-xl font-semibold text-foreground mb-1">Curriculum</h2>
                    <p className="text-sm text-muted-foreground mb-4">
                      {course.modules.length} module{course.modules.length !== 1 ? "s" : ""} · {totalSessions} session{totalSessions !== 1 ? "s" : ""}
                      {totalMinutes > 0 && <> · about {totalMinutes} minutes of video</>}
                    </p>
                    {course.modules.length === 0 ? (
                      <p className="text-muted-foreground bg-muted rounded-xl p-4">The curriculum outline hasn&apos;t been published yet.</p>
                    ) : (
                      <div className="space-y-4">
                        {course.modules.map((mod, mi) => (
                          <div key={mod.id} className="border border-border rounded-xl p-4 bg-card">
                            <h3 className="font-semibold text-card-foreground">Module {mi + 1}: {mod.title}</h3>
                            {mod.description && <p className="text-sm text-muted-foreground mt-1">{mod.description}</p>}
                            <ul className="mt-3 space-y-2">
                              {mod.sessions.map((sess) => (
                                <li key={sess.id} className="flex items-center justify-between gap-3 text-sm">
                                  <span className="inline-flex items-center gap-2 text-foreground"><PlayCircle className="w-4 h-4 text-muted-foreground" />{sess.title}</span>
                                  {sess.duration_minutes != null && (
                                    <span className="inline-flex items-center gap-1 text-muted-foreground"><Clock className="w-3.5 h-3.5" />{sess.duration_minutes} min</span>
                                  )}
                                </li>
                              ))}
                              {mod.hasQuiz && (
                                <li className="flex items-center gap-2 text-sm text-foreground"><HelpCircle className="w-4 h-4 text-muted-foreground" />Module quiz</li>
                              )}
                              {mod.sessions.length === 0 && !mod.hasQuiz && (
                                <li className="text-sm text-muted-foreground">Sessions coming soon.</li>
                              )}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>

                <aside className="md:col-span-1">
                  <div className="border border-border rounded-xl p-5 bg-card md:sticky md:top-24 space-y-4">
                    <p className="text-3xl font-bold text-foreground">
                      {isPaid ? `$${course.price}` : <span className="text-success">Free</span>}
                    </p>
                    <ul className="text-sm text-muted-foreground space-y-1.5">
                      <li>{course.modules.length} modules · {totalSessions} sessions</li>
                      {totalMinutes > 0 && <li>About {totalMinutes} minutes of video</li>}
                      <li>{course.is_practical ? "Includes practical work" : "Video course with quizzes"}</li>
                      {course.category && <li className="capitalize">Category: {course.category}</li>}
                    </ul>
                    {isEnrolled || isOwnCourse ? (
                      <Link to={`/course/${course.id}`} className="block">
                        <Button variant="sprint" className="w-full">{isOwnCourse && !isEnrolled ? "Open course" : "Continue learning"}</Button>
                      </Link>
                    ) : (
                      <>
                        <Button variant="sprint" className="w-full" onClick={handleEnroll} disabled={enrollMutation.isPending}>
                          {enrollMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Zap className="w-4 h-4" /> {user ? "Enroll" : "Log in to enroll"}</>}
                        </Button>
                        {isPaid && (
                          <p className="text-xs text-muted-foreground">
                            Checkout is coming soon in the payment phase — paid courses can&apos;t be enrolled in for free until then.
                          </p>
                        )}
                      </>
                    )}
                    <Link to="/courses" className="block text-center text-sm text-muted-foreground hover:text-foreground transition-colors">Browse other courses</Link>
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
