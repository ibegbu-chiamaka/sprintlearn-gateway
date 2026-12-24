import { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { notifyCourseEnrollment } from "@/lib/notifications";
import { handleThumbnailError } from "@/components/landing/FeaturedCourses";
import { Search, BookOpen, Users, Filter, ArrowUpDown, Loader2, Zap, BadgeCheck } from "lucide-react";

type SortOption = "popular" | "newest" | "price-low" | "price-high" | "title";
type PriceFilter = "all" | "free" | "paid";

interface CourseWithMeta {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: number | null;
  is_practical: boolean | null;
  created_at: string | null;
  category: string | null;
  instructor_id: string;
  instructor: { full_name: string | null; is_verified_expert: boolean | null } | null;
  /** Null when accurate counts are unavailable; the badge is hidden then. */
  enrollment_count: number | null;
}

interface EnrollmentCountRow { course_id: string; enrollment_count: number | string; }

/**
 * Best-effort accurate counts via the optional `get_course_enrollment_counts`
 * RPC (aggregate behind RLS). Returns null if it doesn't exist yet or errors —
 * callers hide counts rather than show wrong numbers from a raw enrollments scan.
 */
async function fetchEnrollmentCounts(): Promise<Record<string, number> | null> {
  try {
    const client = supabase as unknown as {
      rpc: (fn: string) => Promise<{ data: EnrollmentCountRow[] | null; error: { message: string } | null }>;
    };
    const { data, error } = await client.rpc("get_course_enrollment_counts");
    if (error || !data) return null;
    const map: Record<string, number> = {};
    for (const row of data) {
      const count = Number(row.enrollment_count);
      if (row.course_id && Number.isFinite(count)) map[row.course_id] = count;
    }
    return map;
  } catch {
    return null;
  }
}

export default function Courses() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("popular");
  const [priceFilter, setPriceFilter] = useState<PriceFilter>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "video" | "practical">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const { data: courses, isLoading, isError, error } = useQuery({
    queryKey: ["discover-courses"],
    queryFn: async () => {
      const { data: coursesData, error } = await supabase
        .from("courses")
        .select(`*, instructor:profiles!courses_instructor_id_fkey(full_name, is_verified_expert)`)
        .eq("is_published", true);
      if (error) throw error;
      const countMap = await fetchEnrollmentCounts();
      return (coursesData || []).map((c) => ({
        ...c,
        enrollment_count: countMap ? (countMap[c.id] ?? 0) : null,
      })) as CourseWithMeta[];
    },
  });

  const { data: myEnrollments } = useQuery({
    queryKey: ["my-enrollments", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];
      const { data } = await supabase.from("enrollments").select("course_id").eq("user_id", profile.id);
      return data?.map((e) => e.course_id) || [];
    },
    enabled: !!profile?.id,
  });

  const enrollMutation = useMutation({
    mutationFn: async (course: CourseWithMeta) => {
      if (!profile?.id) throw new Error("You need to log in before enrolling.");
      if (course.price && course.price > 0) {
        // Payment is deferred: never free-enroll into a paid course.
        throw new Error("Checkout for paid courses is coming in the payment phase.");
      }
      const { error } = await supabase.from("enrollments").insert({ course_id: course.id, user_id: profile.id });
      if (error) throw error;
      return course;
    },
    onSuccess: (course) => {
      queryClient.invalidateQueries({ queryKey: ["my-enrollments"] });
      queryClient.invalidateQueries({ queryKey: ["discover-courses"] });
      toast.success(`Enrolled in "${course.title}"!`);
      if (profile?.email) {
        void notifyCourseEnrollment(profile.email, profile.full_name ?? undefined, course.id, course.title, course.instructor?.full_name ?? undefined).catch(() => undefined);
      }
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to enroll. Please try again."),
  });

  const handleEnroll = (course: CourseWithMeta) => {
    if (!user) {
      toast.info("Log in to enroll in this course.");
      navigate("/auth?mode=login");
      return;
    }
    if (course.price && course.price > 0) {
      toast.info("Checkout for paid courses is coming soon in the payment phase.", {
        action: { label: "View details", onClick: () => navigate(`/courses/${course.id}`) },
      });
      return;
    }
    enrollMutation.mutate(course);
  };

  const filteredCourses = useMemo(() => {
    if (!courses) return [];
    let result = [...courses];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter((c) =>
        c.title.toLowerCase().includes(q) ||
        c.description?.toLowerCase().includes(q) ||
        c.instructor?.full_name?.toLowerCase().includes(q));
    }
    if (priceFilter === "free") result = result.filter((c) => !c.price || c.price === 0);
    if (priceFilter === "paid") result = result.filter((c) => c.price && c.price > 0);
    if (categoryFilter !== "all") result = result.filter((c) => c.category === categoryFilter);
    if (typeFilter === "practical") result = result.filter((c) => c.is_practical);
    if (typeFilter === "video") result = result.filter((c) => !c.is_practical);
    const byNewest = (a: CourseWithMeta, b: CourseWithMeta) =>
      new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    switch (sortBy) {
      case "popular":
        // Without accurate counts, fall back to newest instead of guessing.
        if (result.some((c) => c.enrollment_count === null)) result.sort(byNewest);
        else result.sort((a, b) => (b.enrollment_count ?? 0) - (a.enrollment_count ?? 0));
        break;
      case "newest": result.sort(byNewest); break;
      case "price-low": result.sort((a, b) => (a.price || 0) - (b.price || 0)); break;
      case "price-high": result.sort((a, b) => (b.price || 0) - (a.price || 0)); break;
      case "title": result.sort((a, b) => a.title.localeCompare(b.title)); break;
    }
    return result;
  }, [courses, searchQuery, sortBy, priceFilter, typeFilter, categoryFilter]);

  const categories = useMemo(() => {
    if (!courses) return [];
    return Array.from(new Set(courses.map((c) => c.category || "general"))).sort();
  }, [courses]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-24 pb-16">
        <div className="container px-4">
          <motion.div className="text-center mb-10" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <h1 className="text-4xl font-bold text-foreground mb-3">Discover <span className="text-sprint">Courses</span></h1>
            <p className="text-lg text-muted-foreground max-w-xl mx-auto">Learn from expert instructors. Find the perfect course to accelerate your career.</p>
          </motion.div>

          <motion.div className="bg-card border border-border rounded-xl p-4 mb-8 space-y-4" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
              <Input placeholder="Search courses, topics, or instructors..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-11 h-12 text-base" />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2"><Filter className="w-4 h-4 text-muted-foreground" /><span className="text-sm text-muted-foreground">Filters:</span></div>
              <Select value={priceFilter} onValueChange={(v) => setPriceFilter(v as PriceFilter)}>
                <SelectTrigger className="w-[130px] h-9"><SelectValue placeholder="Price" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Prices</SelectItem>
                  <SelectItem value="free">Free</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-[150px] h-9"><SelectValue placeholder="Category" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat} value={cat} className="capitalize">{cat.charAt(0).toUpperCase() + cat.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as "all" | "video" | "practical")}>
                <SelectTrigger className="w-[150px] h-9"><SelectValue placeholder="Type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="video">Video Courses</SelectItem>
                  <SelectItem value="practical">Practical</SelectItem>
                </SelectContent>
              </Select>
              <div className="ml-auto flex items-center gap-2">
                <ArrowUpDown className="w-4 h-4 text-muted-foreground" />
                <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
                  <SelectTrigger className="w-[160px] h-9"><SelectValue placeholder="Sort by" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="popular">Most Popular</SelectItem>
                    <SelectItem value="newest">Newest</SelectItem>
                    <SelectItem value="price-low">Price: Low → High</SelectItem>
                    <SelectItem value="price-high">Price: High → Low</SelectItem>
                    <SelectItem value="title">Title A-Z</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </motion.div>

          <p className="text-sm text-muted-foreground mb-4">{filteredCourses.length} course{filteredCourses.length !== 1 ? "s" : ""} found</p>

          {isLoading ? (
            <div className="flex items-center justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-sprint" /></div>
          ) : isError ? (
            <div className="text-center py-20 bg-muted rounded-xl">
              <BookOpen className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-foreground mb-2">Couldn&apos;t load courses</h3>
              <p className="text-muted-foreground">{error instanceof Error ? error.message : "Please try again in a moment."}</p>
            </div>
          ) : filteredCourses.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCourses.map((course, i) => {
                const isEnrolled = myEnrollments?.includes(course.id);
                const isPaid = !!course.price && course.price > 0;
                const isEnrolling = enrollMutation.isPending && enrollMutation.variables?.id === course.id;
                return (
                  <motion.div key={course.id} className="bg-card border border-border rounded-xl overflow-hidden card-hover group" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} whileHover={{ y: -4 }}>
                    <Link to={`/courses/${course.id}`} className="block relative aspect-video" aria-label={`View ${course.title}`}>
                      <img src={course.thumbnail_url || "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=400&h=225&fit=crop"} alt={course.title} className="w-full h-full object-cover" loading="lazy" onError={handleThumbnailError} />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        {course.is_practical && <span className="px-2 py-1 rounded-full bg-sprint text-sprint-foreground text-xs font-medium">Practical</span>}
                        {course.category && course.category !== "general" && <span className="px-2 py-1 rounded-full bg-primary/80 text-primary-foreground text-xs font-medium capitalize">{course.category}</span>}
                      </div>
                      {course.enrollment_count !== null && (
                        <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-1 rounded-full bg-black/60 text-white text-xs"><Users className="w-3 h-3" />{course.enrollment_count}</div>
                      )}
                    </Link>
                    <div className="p-4 space-y-3">
                      <div>
                        <Link to={`/courses/${course.id}`}><h3 className="font-semibold text-card-foreground line-clamp-1 group-hover:text-sprint transition-colors">{course.title}</h3></Link>
                        <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{course.description || "No description available"}</p>
                      </div>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        by {course.instructor?.full_name || "Instructor"}
                        {course.instructor?.is_verified_expert && (
                          <span className="inline-flex items-center gap-0.5 text-sprint" title="Verified expert">
                            <BadgeCheck className="w-3.5 h-3.5" /> Verified
                          </span>
                        )}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-border">
                        <span className="text-lg font-bold text-foreground">{!isPaid ? <span className="text-success">Free</span> : `$${course.price}`}</span>
                        <div className="flex items-center gap-2">
                          <Link to={`/courses/${course.id}`}><Button size="sm" variant="ghost">Details</Button></Link>
                          {isEnrolled ? (
                            <Link to={`/course/${course.id}`}><Button size="sm" variant="outline">Continue</Button></Link>
                          ) : (
                            <Button size="sm" variant="sprint" onClick={() => handleEnroll(course)} disabled={isEnrolling}>
                              {isEnrolling ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Zap className="w-4 h-4" /> Enroll</>}
                            </Button>
                          )}
                        </div>
                      </div>
                      {isPaid && !isEnrolled && <p className="text-xs text-muted-foreground">Checkout coming soon — paid enrollment opens in the payment phase.</p>}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-20 bg-muted rounded-xl">
              <BookOpen className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-foreground mb-2">No courses found</h3>
              <p className="text-muted-foreground">Try adjusting your search or filters</p>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
