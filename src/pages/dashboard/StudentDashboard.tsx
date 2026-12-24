import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { notifyCourseEnrollment } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  BookOpen,
  Search,
  Clock,
  Award,
  Play,
  ChevronRight,
  Zap,
  LogOut,
  User,
  LayoutDashboard,
  GraduationCap,
  Star,
  Settings,
  Download,
} from "lucide-react";

interface Course {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: number | null;
  category?: string | null;
  is_practical?: boolean | null;
  instructor: {
    full_name: string | null;
  } | null;
}

interface Enrollment {
  id: string;
  course_id: string;
  completed_at: string | null;
  course: Course & {
    modules: {
      id: string;
      sessions: { id: string }[];
    }[];
  };
}

const FALLBACK_THUMBNAIL =
  "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=400&h=225&fit=crop";

const TABS = [
  { id: "my-courses", label: "My Courses", icon: LayoutDashboard },
  { id: "browse", label: "Browse Courses", icon: Search },
  { id: "certificates", label: "Certificates", icon: Award },
  { id: "profile", label: "Profile", icon: User },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function StudentDashboard() {
  const { user, profile, signOut } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>("my-courses");
  const [searchQuery, setSearchQuery] = useState("");

  // Fetch enrollments with course details
  const { data: enrollments, isLoading: enrollmentsLoading } = useQuery({
    queryKey: ["enrollments", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];

      const { data, error } = await supabase
        .from("enrollments")
        .select(`
          *,
          course:courses(
            *,
            instructor:profiles!courses_instructor_id_fkey(full_name),
            modules(id, sessions(id))
          )
        `)
        .eq("user_id", profile.id);

      if (error) throw error;
      return data as unknown as Enrollment[];
    },
    enabled: !!profile?.id,
  });

  // Fetch user progress
  const { data: userProgress } = useQuery({
    queryKey: ["user-progress", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];

      const { data, error } = await supabase
        .from("user_progress")
        .select("*")
        .eq("user_id", profile.id);

      if (error) throw error;
      return data;
    },
    enabled: !!profile?.id,
  });

  // Fetch available courses for marketplace
  const { data: availableCourses, isLoading: availableLoading } = useQuery({
    queryKey: ["available-courses"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("courses")
        .select(`
          *,
          instructor:profiles!courses_instructor_id_fkey(full_name)
        `)
        .eq("is_published", true)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data as unknown as Course[];
    },
  });

  const getSessionIds = (enrollment: Enrollment): string[] =>
    enrollment.course.modules?.flatMap(
      (m) => m.sessions?.map((s) => s.id) || []
    ) || [];

  const getCompletedSessionCount = (enrollment: Enrollment): number => {
    const sessionIds = new Set(getSessionIds(enrollment));
    return (
      userProgress?.filter((p) => sessionIds.has(p.session_id) && p.completed)
        .length || 0
    );
  };

  // Calculate progress for a course
  const getCourseProgress = (enrollment: Enrollment): number => {
    const totalSessions = getSessionIds(enrollment).length;
    if (totalSessions === 0) return 0;
    return Math.round((getCompletedSessionCount(enrollment) / totalSessions) * 100);
  };

  const completedEnrollments =
    enrollments?.filter((e) => getCourseProgress(e) === 100) || [];
  const completedCoursesCount = completedEnrollments.length;

  // Sessions completed across enrolled courses only
  const enrolledSessionIds = new Set(
    (enrollments || []).flatMap((e) => getSessionIds(e))
  );
  const sessionsCompleted =
    userProgress?.filter(
      (p) => p.completed && enrolledSessionIds.has(p.session_id)
    ).length || 0;

  const query = searchQuery.trim().toLowerCase();
  const matchesSearch = (course: Course) =>
    !query ||
    course.title.toLowerCase().includes(query) ||
    (course.description || "").toLowerCase().includes(query) ||
    (course.category || "").toLowerCase().includes(query) ||
    (course.instructor?.full_name || "").toLowerCase().includes(query);

  const filteredEnrollments = (enrollments || []).filter((e) =>
    matchesSearch(e.course)
  );

  // All non-enrolled courses (browse tab); recommended is a short slice of these
  const enrolledCourseIds = enrollments?.map((e) => e.course_id) || [];
  const nonEnrolledCourses = (availableCourses || []).filter(
    (c) => !enrolledCourseIds.includes(c.id)
  );
  const browseCourses = nonEnrolledCourses.filter(matchesSearch);
  const recommendedCourses = browseCourses.slice(0, 4);

  return (
    <div className="min-h-screen bg-background flex">
      {/* Sidebar */}
      <aside className="w-64 bg-sidebar border-r border-sidebar-border hidden lg:flex flex-col">
        <div className="p-6 border-b border-sidebar-border">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-sprint flex items-center justify-center">
              <Zap className="w-5 h-5 text-sprint-foreground" />
            </div>
            <span className="text-xl font-bold text-sidebar-foreground">
              Skill<span className="text-sprint">Sprint</span>
            </span>
          </Link>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                activeTab === id
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent/50"
              }`}
            >
              <Icon className="w-5 h-5" />
              {label}
            </button>
          ))}
          <Link
            to="/settings"
            className="w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-sidebar-foreground hover:bg-sidebar-accent/50"
          >
            <Settings className="w-5 h-5" />
            Settings
          </Link>
        </nav>

        <div className="p-4 border-t border-sidebar-border">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-sidebar-accent flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-sidebar-accent-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-sidebar-foreground truncate">
                {profile?.full_name || "Student"}
              </p>
              <p className="text-xs text-sidebar-foreground/60 truncate">{user?.email}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-sidebar-foreground/70 hover:text-sidebar-foreground"
            onClick={signOut}
          >
            <LogOut className="w-4 h-4 mr-2" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto min-w-0">
        <header className="sticky top-0 z-10 bg-background/80 backdrop-blur-lg border-b border-border px-4 sm:px-6 py-4">
          {/* Mobile top bar */}
          <div className="flex items-center justify-between mb-3 lg:hidden">
            <Link to="/" className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-sprint flex items-center justify-center">
                <Zap className="w-5 h-5 text-sprint-foreground" />
              </div>
              <span className="text-lg font-bold text-foreground">
                Skill<span className="text-sprint">Sprint</span>
              </span>
            </Link>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" asChild aria-label="Settings">
                <Link to="/settings">
                  <Settings className="w-5 h-5" />
                </Link>
              </Button>
              <Button variant="ghost" size="sm" onClick={signOut}>
                <LogOut className="w-4 h-4 mr-1" />
                Sign Out
              </Button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-foreground">
                Welcome back, {profile?.full_name?.split(" ")[0] || "Student"}!
              </h1>
              <p className="text-muted-foreground">Continue your learning journey</p>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search courses..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 pr-4 py-2 rounded-lg border border-input bg-background text-sm w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          {/* Mobile tabs */}
          <nav className="flex gap-2 mt-3 overflow-x-auto pb-1 lg:hidden">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition-colors ${
                  activeTab === id
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-muted"
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </nav>
        </header>

        <div className="p-4 sm:p-6">
          {activeTab === "my-courses" && (
            <>
              {/* Stats */}
              <motion.div
                className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
              >
                <div className="bg-card border border-border rounded-xl p-6">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-sprint/10 flex items-center justify-center">
                      <BookOpen className="w-6 h-6 text-sprint" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-foreground">{enrollments?.length || 0}</p>
                      <p className="text-sm text-muted-foreground">Enrolled Courses</p>
                    </div>
                  </div>
                </div>
                <div className="bg-card border border-border rounded-xl p-6">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                      <Clock className="w-6 h-6 text-primary" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-foreground">{sessionsCompleted}</p>
                      <p className="text-sm text-muted-foreground">Sessions Completed</p>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setActiveTab("certificates")}
                  className="bg-card border border-border rounded-xl p-6 text-left hover:border-sprint/50 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-success/10 flex items-center justify-center">
                      <Award className="w-6 h-6 text-success" />
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-foreground">{completedCoursesCount}</p>
                      <p className="text-sm text-muted-foreground">Certificates Earned</p>
                    </div>
                  </div>
                </button>
              </motion.div>

              {/* Enrolled Courses */}
              <motion.section
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.1 }}
                className="mb-8"
              >
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-foreground">Continue Learning</h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() => setActiveTab("browse")}
                  >
                    View All <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>

                {enrollmentsLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sprint" />
                  </div>
                ) : filteredEnrollments.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filteredEnrollments.map((enrollment) => {
                      const progress = getCourseProgress(enrollment);
                      const totalSessions = getSessionIds(enrollment).length;
                      const completedSessions = getCompletedSessionCount(enrollment);

                      return (
                        <motion.div
                          key={enrollment.id}
                          className="bg-card border border-border rounded-xl overflow-hidden card-hover"
                          whileHover={{ y: -4 }}
                        >
                          <Link to={`/courses/${enrollment.course_id}`} className="block">
                            <div className="relative aspect-video">
                              <img
                                src={enrollment.course.thumbnail_url || FALLBACK_THUMBNAIL}
                                alt={enrollment.course.title}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                              {progress === 100 && (
                                <div className="absolute top-3 right-3 px-2 py-1 rounded-full bg-success text-success-foreground text-xs font-medium">
                                  Completed
                                </div>
                              )}
                            </div>
                          </Link>
                          <div className="p-4">
                            <Link to={`/courses/${enrollment.course_id}`}>
                              <h3 className="font-semibold text-card-foreground mb-1 line-clamp-1 hover:text-sprint transition-colors">
                                {enrollment.course.title}
                              </h3>
                            </Link>
                            <p className="text-sm text-muted-foreground mb-3">
                              {enrollment.course.instructor?.full_name || "Instructor"}
                            </p>
                            <div className="space-y-2 mb-4">
                              <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">
                                  {completedSessions}/{totalSessions} sessions
                                </span>
                                <span className="font-medium text-sprint">{progress}%</span>
                              </div>
                              <Progress value={progress} className="h-2" />
                            </div>
                            <Button variant="sprint" size="sm" className="w-full" asChild>
                              <Link to={`/course/${enrollment.course_id}`}>
                                <Play className="w-4 h-4 mr-2" />
                                {progress === 100
                                  ? "Review Course"
                                  : progress > 0
                                    ? "Continue"
                                    : "Start Course"}
                              </Link>
                            </Button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                ) : enrollments && enrollments.length > 0 ? (
                  <div className="text-center py-12 bg-muted rounded-xl">
                    <Search className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                    <p className="text-muted-foreground">
                      No enrolled courses match "{searchQuery}"
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => setSearchQuery("")}
                    >
                      Clear Search
                    </Button>
                  </div>
                ) : (
                  <div className="text-center py-12 bg-muted rounded-xl">
                    <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                    <p className="text-muted-foreground">No courses enrolled yet</p>
                    <Button
                      variant="sprint"
                      size="sm"
                      className="mt-4"
                      onClick={() => setActiveTab("browse")}
                    >
                      Browse Courses
                    </Button>
                  </div>
                )}
              </motion.section>

              {/* Recommended Courses */}
              <motion.section
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.2 }}
              >
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-foreground">Recommended for You</h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() => setActiveTab("browse")}
                  >
                    Browse All <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>

                {recommendedCourses.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {recommendedCourses.map((course) => (
                      <CourseCard key={course.id} course={course} />
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 bg-muted rounded-xl">
                    <Star className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                    <p className="text-muted-foreground">
                      {query
                        ? `No courses match "${searchQuery}"`
                        : "No recommendations available"}
                    </p>
                  </div>
                )}
              </motion.section>
            </>
          )}

          {activeTab === "browse" && (
            <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-foreground">Browse Courses</h2>
                <Button variant="ghost" size="sm" className="text-muted-foreground" asChild>
                  <Link to="/courses">
                    Full Catalog <ChevronRight className="w-4 h-4 ml-1" />
                  </Link>
                </Button>
              </div>
              {availableLoading || enrollmentsLoading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sprint" />
                </div>
              ) : browseCourses.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {browseCourses.map((course) => (
                    <CourseCard key={course.id} course={course} />
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 bg-muted rounded-xl">
                  <Search className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">
                    {query
                      ? `No courses match "${searchQuery}"`
                      : "No new courses available — you're enrolled in everything published."}
                  </p>
                  {query && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => setSearchQuery("")}
                    >
                      Clear Search
                    </Button>
                  )}
                </div>
              )}
            </motion.section>
          )}

          {activeTab === "certificates" && (
            <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <h2 className="text-xl font-bold text-foreground mb-2">My Certificates</h2>
              <p className="text-sm text-muted-foreground mb-4">
                Courses you've completed 100%. For practical courses, a passing
                practical submission may also be required before your certificate
                can be downloaded.
              </p>
              {enrollmentsLoading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sprint" />
                </div>
              ) : completedEnrollments.length > 0 ? (
                <div className="grid gap-4">
                  {completedEnrollments.map((enrollment) => (
                    <div
                      key={enrollment.id}
                      className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-4"
                    >
                      <div className="w-12 h-12 rounded-xl bg-success/10 flex items-center justify-center shrink-0">
                        <Award className="w-6 h-6 text-success" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <Link to={`/courses/${enrollment.course_id}`}>
                          <h3 className="font-semibold text-card-foreground hover:text-sprint transition-colors">
                            {enrollment.course.title}
                          </h3>
                        </Link>
                        <p className="text-sm text-muted-foreground">
                          {enrollment.course.instructor?.full_name || "Instructor"} • 100% complete
                          {enrollment.course.is_practical
                            ? " • Practical pass may be required"
                            : ""}
                        </p>
                      </div>
                      <Button variant="sprint" size="sm" asChild>
                        <Link to={`/course/${enrollment.course_id}`}>
                          <Download className="w-4 h-4 mr-2" />
                          Download Certificate
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 bg-muted rounded-xl">
                  <Award className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">
                    No certificates yet — finish a course to earn one.
                  </p>
                  <Button
                    variant="sprint"
                    size="sm"
                    className="mt-4"
                    onClick={() => setActiveTab("my-courses")}
                  >
                    Continue Learning
                  </Button>
                </div>
              )}
            </motion.section>
          )}

          {activeTab === "profile" && (
            <motion.section initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <h2 className="text-xl font-bold text-foreground mb-4">My Profile</h2>
              <div className="bg-card border border-border rounded-xl p-6 max-w-2xl">
                <div className="flex items-center gap-4 mb-6">
                  {profile?.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile.full_name || "Student"}
                      className="w-16 h-16 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-sprint/10 flex items-center justify-center">
                      <GraduationCap className="w-8 h-8 text-sprint" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-lg font-semibold text-card-foreground truncate">
                      {profile?.full_name || "Student"}
                    </p>
                    <p className="text-sm text-muted-foreground truncate">
                      {profile?.email || user?.email}
                    </p>
                    <p className="text-sm text-muted-foreground capitalize">
                      {profile?.role || "student"}
                    </p>
                  </div>
                </div>
                {profile?.bio && (
                  <p className="text-sm text-muted-foreground mb-6">{profile.bio}</p>
                )}
                <div className="grid grid-cols-3 gap-4 mb-6 text-center">
                  <div>
                    <p className="text-xl font-bold text-foreground">{enrollments?.length || 0}</p>
                    <p className="text-xs text-muted-foreground">Enrolled</p>
                  </div>
                  <div>
                    <p className="text-xl font-bold text-foreground">{sessionsCompleted}</p>
                    <p className="text-xs text-muted-foreground">Sessions Done</p>
                  </div>
                  <div>
                    <p className="text-xl font-bold text-foreground">{completedCoursesCount}</p>
                    <p className="text-xs text-muted-foreground">Certificates</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button variant="sprint" asChild>
                    <Link to="/settings">
                      <Settings className="w-4 h-4 mr-2" />
                      Edit in Settings
                    </Link>
                  </Button>
                  <Button variant="outline" onClick={signOut}>
                    <LogOut className="w-4 h-4 mr-2" />
                    Sign Out
                  </Button>
                </div>
              </div>
            </motion.section>
          )}
        </div>
      </main>
    </div>
  );
}

// Course card component for marketplace
function CourseCard({ course }: { course: Course }) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const isPaid = (course.price ?? 0) > 0;

  const enrollMutation = useMutation({
    mutationFn: async () => {
      if (!profile?.id) throw new Error("Not authenticated");
      // Paid courses must go through checkout (payment phase) — never free-enroll.
      if (isPaid) {
        throw new Error("Checkout is coming soon for paid courses.");
      }

      const { error } = await supabase.from("enrollments").insert({
        course_id: course.id,
        user_id: profile.id,
      });

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["enrollments"] });
      queryClient.invalidateQueries({ queryKey: ["available-courses"] });
      toast.success(`Enrolled in "${course.title}"`);
      // Best-effort confirmation email; never block enrollment on it.
      if (profile?.email) {
        void notifyCourseEnrollment(
          profile.email,
          profile.full_name ?? undefined,
          course.id,
          course.title,
          course.instructor?.full_name ?? undefined
        ).catch(() => undefined);
      }
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Could not enroll. Please try again."
      );
    },
  });

  return (
    <motion.div
      className="bg-card border border-border rounded-xl overflow-hidden card-hover flex flex-col sm:flex-row"
      whileHover={{ y: -4 }}
    >
      <Link to={`/courses/${course.id}`} className="sm:w-48 flex-shrink-0 block">
        <img
          src={course.thumbnail_url || FALLBACK_THUMBNAIL}
          alt={course.title}
          className="w-full h-40 sm:h-full object-cover"
        />
      </Link>
      <div className="p-4 flex flex-col justify-between flex-1 min-w-0">
        <div>
          <Link to={`/courses/${course.id}`}>
            <h3 className="font-semibold text-card-foreground mb-1 hover:text-sprint transition-colors">
              {course.title}
            </h3>
          </Link>
          <p className="text-sm text-muted-foreground mb-2">
            {course.instructor?.full_name || "Instructor"}
          </p>
          <p className="text-sm text-muted-foreground line-clamp-2">
            {course.description}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2 mt-4">
          <span className="text-lg font-bold text-sprint">
            {isPaid ? `$${course.price}` : "Free"}
          </span>
          {isPaid ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                toast.info("Checkout is coming soon — paid enrollment opens in the payment phase.")
              }
            >
              Checkout Coming Soon
            </Button>
          ) : (
            <Button
              variant="sprint"
              size="sm"
              onClick={() => enrollMutation.mutate()}
              disabled={enrollMutation.isPending}
            >
              {enrollMutation.isPending ? "Enrolling..." : "Enroll Now"}
            </Button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
