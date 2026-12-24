import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Zap,
  LogOut,
  LayoutDashboard,
  BookOpen,
  DollarSign,
  Users,
  Plus,
  Eye,
  Edit,
  Trash2,
  FileCheck,
  Download,
  CheckCircle,
  XCircle,
  Clock,
  BadgeCheck,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

interface Course {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: number | null;
  category: string | null;
  is_published: boolean | null;
  is_practical: boolean | null;
  created_at: string | null;
  _count?: {
    enrollments: number;
  };
}

interface Submission {
  id: string;
  file_url: string;
  file_name: string | null;
  status: "pending" | "pass" | "fail";
  submitted_at: string;
  feedback: string | null;
  student: {
    full_name: string | null;
    email: string;
  } | null;
  course: {
    title: string;
  } | null;
}

interface WithdrawalRequest {
  id: string;
  instructor_id: string;
  amount: number;
  status: string | null;
  requested_at: string | null;
  processed_at: string | null;
}

interface VerificationRequest {
  id: string;
  instructor_id: string;
  documents_url: string | null;
  status: string | null;
  requested_at: string | null;
  reviewed_at: string | null;
}

interface EditCourseForm {
  title: string;
  description: string;
  price: string;
  category: string;
  thumbnail_url: string;
  is_practical: boolean;
  is_published: boolean;
}

const TABS = [
  { id: "courses", label: "My Courses", icon: LayoutDashboard },
  { id: "submissions", label: "Grading Queue", icon: FileCheck },
  { id: "revenue", label: "Revenue Hub", icon: DollarSign },
  { id: "verification", label: "Verification", icon: ShieldCheck },
] as const;

type TabId = (typeof TABS)[number]["id"];

const isValidUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const statusBadgeVariant = (
  status: string | null
): "default" | "secondary" | "destructive" | "outline" => {
  switch ((status || "pending").toLowerCase()) {
    case "approved":
    case "pass":
      return "default";
    case "rejected":
    case "fail":
      return "destructive";
    case "pending":
      return "secondary";
    default:
      return "outline";
  }
};

export default function InstructorDashboard() {
  const navigate = useNavigate();
  const { user, profile, signOut } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<TabId>("courses");
  const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);
  const [feedback, setFeedback] = useState("");
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [editForm, setEditForm] = useState<EditCourseForm>({
    title: "",
    description: "",
    price: "0",
    category: "",
    thumbnail_url: "",
    is_practical: false,
    is_published: false,
  });
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);
  const [withdrawalOpen, setWithdrawalOpen] = useState(false);
  const [withdrawalAmount, setWithdrawalAmount] = useState("");
  const [documentsUrl, setDocumentsUrl] = useState("");

  // Fetch instructor's courses
  const { data: courses, isLoading: coursesLoading } = useQuery({
    queryKey: ["instructor-courses", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];

      const { data, error } = await supabase
        .from("courses")
        .select("*")
        .eq("instructor_id", profile.id)
        .order("created_at", { ascending: false });

      if (error) throw error;

      const coursesWithCounts = await Promise.all(
        data.map(async (course) => {
          const { count } = await supabase
            .from("enrollments")
            .select("*", { count: "exact", head: true })
            .eq("course_id", course.id);

          return {
            ...course,
            _count: { enrollments: count || 0 },
          };
        })
      );

      return coursesWithCounts as Course[];
    },
    enabled: !!profile?.id,
  });

  // Fetch practical submissions
  const { data: submissions } = useQuery({
    queryKey: ["practical-submissions", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return [];

      const { data: courseIds } = await supabase
        .from("courses")
        .select("id")
        .eq("instructor_id", profile.id)
        .eq("is_practical", true);

      if (!courseIds || courseIds.length === 0) return [];

      const ids = courseIds.map((c) => c.id);

      const { data, error } = await supabase
        .from("practical_submissions")
        .select(`
          *,
          student:profiles!practical_submissions_student_id_fkey(full_name, email),
          course:courses!practical_submissions_course_id_fkey(title)
        `)
        .in("course_id", ids)
        .order("submitted_at", { ascending: false });

      if (error) throw error;
      return data as unknown as Submission[];
    },
    enabled: !!profile?.id,
  });

  // Fetch revenue + withdrawal history
  const { data: revenueData } = useQuery({
    queryKey: ["instructor-revenue", profile?.id],
    queryFn: async () => {
      const empty = {
        total: 0,
        pending: 0,
        approved: 0,
        available: 0,
        thisMonth: 0,
        lastMonth: 0,
        withdrawals: [] as WithdrawalRequest[],
      };
      if (!profile?.id) return empty;

      const { data, error } = await supabase
        .from("instructor_revenue")
        .select("amount,created_at")
        .eq("instructor_id", profile.id);

      if (error) throw error;

      const now = new Date();
      const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

      let total = 0;
      let thisMonth = 0;
      let lastMonth = 0;
      for (const row of data) {
        const amount = Number(row.amount) || 0;
        total += amount;
        if (row.created_at) {
          const created = new Date(row.created_at);
          if (created >= thisMonthStart) thisMonth += amount;
          else if (created >= lastMonthStart) lastMonth += amount;
        }
      }

      const { data: withdrawals, error: withdrawalsError } = await supabase
        .from("withdrawal_requests")
        .select("*")
        .eq("instructor_id", profile.id)
        .order("requested_at", { ascending: false });

      if (withdrawalsError) throw withdrawalsError;

      const sumByStatus = (status: string) =>
        (withdrawals || [])
          .filter((w) => (w.status || "").toLowerCase() === status)
          .reduce((sum, w) => sum + (Number(w.amount) || 0), 0);

      const pending = sumByStatus("pending");
      const approved = sumByStatus("approved");
      const available = Math.max(0, total - pending - approved);

      return {
        total,
        pending,
        approved,
        available,
        thisMonth,
        lastMonth,
        withdrawals: (withdrawals || []) as WithdrawalRequest[],
      };
    },
    enabled: !!profile?.id,
  });

  // Fetch own verification request
  const { data: verificationRequest, isLoading: verificationLoading } = useQuery({
    queryKey: ["verification-request", profile?.id],
    queryFn: async () => {
      if (!profile?.id) return null;

      const { data, error } = await supabase
        .from("verification_requests")
        .select("*")
        .eq("instructor_id", profile.id)
        .maybeSingle();

      if (error) throw error;
      return data as VerificationRequest | null;
    },
    enabled: !!profile?.id,
  });

  // Prefill the documents URL once the existing request loads
  useEffect(() => {
    if (verificationRequest?.documents_url) {
      setDocumentsUrl(verificationRequest.documents_url);
    }
    // Only on first load of a given request, not while the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verificationRequest?.id]);

  const availableBalance = revenueData?.available ?? 0;

  // Publish/unpublish course
  const togglePublishMutation = useMutation({
    mutationFn: async ({ courseId, isPublished }: { courseId: string; isPublished: boolean }) => {
      const { error } = await supabase
        .from("courses")
        .update({ is_published: !isPublished })
        .eq("id", courseId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["instructor-courses"] });
      toast.success("Course updated");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not update course"),
  });

  // Edit course
  const editCourseMutation = useMutation({
    mutationFn: async () => {
      if (!editingCourse) throw new Error("No course selected");
      const price = Number(editForm.price);
      const { error } = await supabase
        .from("courses")
        .update({
          title: editForm.title.trim(),
          description: editForm.description.trim() || null,
          price,
          category: editForm.category.trim() || null,
          thumbnail_url: editForm.thumbnail_url.trim() || null,
          is_practical: editForm.is_practical,
          is_published: editForm.is_published,
        })
        .eq("id", editingCourse.id);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["instructor-courses"] });
      setEditingCourse(null);
      toast.success("Course updated");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not update course"),
  });

  const openEditCourse = (course: Course) => {
    setEditForm({
      title: course.title || "",
      description: course.description || "",
      price: String(course.price ?? 0),
      category: course.category || "",
      thumbnail_url: course.thumbnail_url || "",
      is_practical: !!course.is_practical,
      is_published: !!course.is_published,
    });
    setEditingCourse(course);
  };

  const handleEditSubmit = () => {
    if (!editForm.title.trim()) {
      toast.error("Title is required");
      return;
    }
    const price = Number(editForm.price);
    if (editForm.price.trim() === "" || !Number.isFinite(price) || price < 0) {
      toast.error("Price must be a number of 0 or more (0 = free)");
      return;
    }
    if (editForm.thumbnail_url.trim() && !isValidUrl(editForm.thumbnail_url.trim())) {
      toast.error("Thumbnail URL must be a valid http(s) URL");
      return;
    }
    editCourseMutation.mutate();
  };

  // Delete course
  const deleteCourseMutation = useMutation({
    mutationFn: async (courseId: string) => {
      const { error } = await supabase.from("courses").delete().eq("id", courseId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["instructor-courses"] });
      setDeletingCourse(null);
      toast.success("Course deleted");
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? `Could not delete course: ${error.message}`
          : "Could not delete course"
      ),
  });

  // Request withdrawal
  const withdrawalMutation = useMutation({
    mutationFn: async (amount: number) => {
      if (!profile?.id) throw new Error("Not authenticated");
      const { error } = await supabase.from("withdrawal_requests").insert({
        instructor_id: profile.id,
        amount,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["instructor-revenue"] });
      setWithdrawalOpen(false);
      setWithdrawalAmount("");
      toast.success("Withdrawal requested");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not request withdrawal"),
  });

  const handleWithdrawalSubmit = () => {
    const amount = Number(withdrawalAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter an amount greater than 0");
      return;
    }
    if (amount > availableBalance) {
      toast.error(
        `Amount exceeds your available balance of $${availableBalance.toFixed(2)}`
      );
      return;
    }
    withdrawalMutation.mutate(amount);
  };

  // Verification request (insert or update; one row per instructor)
  const verificationMutation = useMutation({
    mutationFn: async (url: string) => {
      if (!profile?.id) throw new Error("Not authenticated");
      const { error } = await supabase.from("verification_requests").upsert(
        {
          instructor_id: profile.id,
          documents_url: url,
          status: "pending",
          requested_at: new Date().toISOString(),
          reviewed_at: null,
        },
        { onConflict: "instructor_id" }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["verification-request"] });
      toast.success("Verification request submitted");
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : "Could not submit verification request"
      ),
  });

  const handleVerificationSubmit = () => {
    const url = documentsUrl.trim();
    if (!url || !isValidUrl(url)) {
      toast.error("Enter a valid http(s) link to your verification documents");
      return;
    }
    verificationMutation.mutate(url);
  };

  // Grade submission (also used to re-grade)
  const gradeSubmissionMutation = useMutation({
    mutationFn: async ({
      submissionId,
      status,
      feedback: gradeFeedback,
    }: {
      submissionId: string;
      status: "pass" | "fail";
      feedback: string;
    }) => {
      const { error } = await supabase
        .from("practical_submissions")
        .update({
          status,
          feedback: gradeFeedback.trim() || null,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", submissionId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["practical-submissions"] });
      setSelectedSubmission(null);
      setFeedback("");
      toast.success("Submission graded");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not grade submission"),
  });

  const openGrading = (submission: Submission) => {
    setFeedback(submission.feedback || "");
    setSelectedSubmission(submission);
  };

  const pendingSubmissions = submissions?.filter((s) => s.status === "pending") || [];
  const totalStudents =
    courses?.reduce((sum, c) => sum + (c._count?.enrollments || 0), 0) || 0;

  const tabButton = (id: TabId, label: string, Icon: (typeof TABS)[number]["icon"]) => (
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
      {id === "submissions" && pendingSubmissions.length > 0 && (
        <span className="ml-auto px-2 py-0.5 rounded-full bg-sprint text-sprint-foreground text-xs">
          {pendingSubmissions.length}
        </span>
      )}
    </button>
  );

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
          {TABS.map(({ id, label, icon }) => tabButton(id, label, icon))}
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
              <BookOpen className="w-5 h-5 text-sidebar-accent-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium text-sidebar-foreground truncate">
                  {profile?.full_name || "Instructor"}
                </p>
                {profile?.is_verified_expert && (
                  <BadgeCheck className="w-4 h-4 text-sprint shrink-0" />
                )}
              </div>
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

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-foreground">Instructor Dashboard</h1>
              <p className="text-muted-foreground">Manage your courses and students</p>
            </div>
            <Button
              variant="sprint"
              className="shrink-0"
              onClick={() => navigate("/dashboard/instructor/create")}
            >
              <Plus className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">Create Course</span>
              <span className="sm:hidden">Create</span>
            </Button>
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
                {id === "submissions" && pendingSubmissions.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-sprint text-sprint-foreground text-xs">
                    {pendingSubmissions.length}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </header>

        <div className="p-4 sm:p-6">
          {/* Stats */}
          <motion.div
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-8"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <div className="bg-card border border-border rounded-xl p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-sprint/10 flex items-center justify-center">
                  <BookOpen className="w-6 h-6 text-sprint" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{courses?.length || 0}</p>
                  <p className="text-sm text-muted-foreground">Total Courses</p>
                </div>
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Users className="w-6 h-6 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{totalStudents}</p>
                  <p className="text-sm text-muted-foreground">Total Students</p>
                </div>
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-success/10 flex items-center justify-center">
                  <DollarSign className="w-6 h-6 text-success" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">
                    ${(revenueData?.total ?? 0).toFixed(2)}
                  </p>
                  <p className="text-sm text-muted-foreground">Total Revenue</p>
                </div>
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-warning/10 flex items-center justify-center">
                  <FileCheck className="w-6 h-6 text-warning" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{pendingSubmissions.length}</p>
                  <p className="text-sm text-muted-foreground">Pending Reviews</p>
                </div>
              </div>
            </div>
          </motion.div>

          {/* Courses Tab */}
          {activeTab === "courses" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <h2 className="text-xl font-bold text-foreground mb-4">My Courses</h2>

              {coursesLoading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sprint" />
                </div>
              ) : courses && courses.length > 0 ? (
                <div className="grid gap-4">
                  {courses.map((course) => (
                    <div
                      key={course.id}
                      className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-4"
                    >
                      <Link to={`/courses/${course.id}`} className="shrink-0">
                        <img
                          src={
                            course.thumbnail_url ||
                            "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=100&h=60&fit=crop"
                          }
                          alt={course.title}
                          className="w-full sm:w-24 h-32 sm:h-16 object-cover rounded-lg"
                        />
                      </Link>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/courses/${course.id}`}>
                            <h3 className="font-semibold text-card-foreground hover:text-sprint transition-colors">
                              {course.title}
                            </h3>
                          </Link>
                          <Badge variant={course.is_published ? "default" : "secondary"}>
                            {course.is_published ? "Published" : "Draft"}
                          </Badge>
                          {course.is_practical && <Badge variant="outline">Practical</Badge>}
                          {course.category && <Badge variant="outline">{course.category}</Badge>}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {course._count?.enrollments || 0} students •{" "}
                          {(course.price ?? 0) > 0 ? `$${course.price}` : "Free"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={togglePublishMutation.isPending}
                          onClick={() =>
                            togglePublishMutation.mutate({
                              courseId: course.id,
                              isPublished: !!course.is_published,
                            })
                          }
                        >
                          {course.is_published ? "Unpublish" : "Publish"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Preview ${course.title}`}
                          title="Preview course"
                          onClick={() => navigate(`/courses/${course.id}`)}
                        >
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${course.title}`}
                          title="Edit course"
                          onClick={() => openEditCourse(course)}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${course.title}`}
                          title="Delete course"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeletingCourse(course)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 bg-muted rounded-xl">
                  <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground mb-4">No courses yet</p>
                  <Button variant="sprint" onClick={() => navigate("/dashboard/instructor/create")}>
                    <Plus className="w-4 h-4 mr-2" />
                    Create Your First Course
                  </Button>
                </div>
              )}
            </motion.div>
          )}

          {/* Submissions Tab */}
          {activeTab === "submissions" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <h2 className="text-xl font-bold text-foreground mb-4">Grading Queue</h2>

              {submissions && submissions.length > 0 ? (
                <div className="space-y-4">
                  {submissions.map((submission) => (
                    <div
                      key={submission.id}
                      className="bg-card border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-4"
                    >
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          submission.status === "pending"
                            ? "bg-warning/10"
                            : submission.status === "pass"
                              ? "bg-success/10"
                              : "bg-destructive/10"
                        }`}
                      >
                        {submission.status === "pending" ? (
                          <Clock className="w-5 h-5 text-warning" />
                        ) : submission.status === "pass" ? (
                          <CheckCircle className="w-5 h-5 text-success" />
                        ) : (
                          <XCircle className="w-5 h-5 text-destructive" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-card-foreground">
                            {submission.student?.full_name || submission.student?.email || "Student"}
                          </p>
                          <Badge variant={statusBadgeVariant(submission.status)}>
                            {submission.status}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {submission.course?.title} • {submission.file_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Submitted {new Date(submission.submitted_at).toLocaleDateString()}
                        </p>
                        {submission.feedback && (
                          <p className="text-sm text-muted-foreground mt-2">
                            <span className="font-medium text-card-foreground">Feedback: </span>
                            {submission.feedback}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button variant="ghost" size="icon" asChild aria-label="Download submission">
                          <a
                            href={submission.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Download submission"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        </Button>
                        <Button
                          variant="sprint"
                          size="sm"
                          onClick={() => openGrading(submission)}
                        >
                          {submission.status === "pending" ? "Grade" : "Re-grade"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 bg-muted rounded-xl">
                  <FileCheck className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">No submissions to review</p>
                </div>
              )}
            </motion.div>
          )}

          {/* Revenue Tab */}
          {activeTab === "revenue" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-6"
            >
              <h2 className="text-xl font-bold text-foreground mb-4">Revenue Hub</h2>

              <div className="grid md:grid-cols-2 gap-6">
                <div className="bg-card border border-border rounded-xl p-6">
                  <h3 className="text-lg font-semibold text-card-foreground mb-4">Balance</h3>
                  <div className="space-y-4">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Total Earnings</span>
                      <span className="font-bold text-foreground">
                        ${(revenueData?.total ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Pending Withdrawal</span>
                      <span className="font-medium text-warning">
                        ${(revenueData?.pending ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Approved Withdrawals</span>
                      <span className="font-medium text-foreground">
                        ${(revenueData?.approved ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-4 border-t border-border">
                      <span className="text-muted-foreground">Available</span>
                      <span className="font-bold text-success">
                        ${availableBalance.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="sprint"
                    className="w-full mt-6"
                    onClick={() => setWithdrawalOpen(true)}
                  >
                    Request Withdrawal
                  </Button>
                </div>

                <div className="bg-card border border-border rounded-xl p-6">
                  <h3 className="text-lg font-semibold text-card-foreground mb-4">Quick Stats</h3>
                  <div className="space-y-4">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">This Month</span>
                      <span className="font-bold text-foreground">
                        ${(revenueData?.thisMonth ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Last Month</span>
                      <span className="font-medium text-foreground">
                        ${(revenueData?.lastMonth ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Average per Course</span>
                      <span className="font-medium text-foreground">
                        $
                        {courses && courses.length > 0
                          ? ((revenueData?.total || 0) / courses.length).toFixed(2)
                          : "0.00"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-card border border-border rounded-xl p-6">
                <h3 className="text-lg font-semibold text-card-foreground mb-4">
                  Withdrawal History
                </h3>
                {revenueData?.withdrawals && revenueData.withdrawals.length > 0 ? (
                  <div className="space-y-3">
                    {revenueData.withdrawals.map((withdrawal) => (
                      <div
                        key={withdrawal.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0"
                      >
                        <div>
                          <p className="font-medium text-card-foreground">
                            ${Number(withdrawal.amount).toFixed(2)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Requested{" "}
                            {withdrawal.requested_at
                              ? new Date(withdrawal.requested_at).toLocaleDateString()
                              : "—"}
                            {withdrawal.processed_at
                              ? ` • Processed ${new Date(withdrawal.processed_at).toLocaleDateString()}`
                              : ""}
                          </p>
                        </div>
                        <Badge variant={statusBadgeVariant(withdrawal.status)}>
                          {withdrawal.status || "pending"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No withdrawals requested yet.</p>
                )}
              </div>
            </motion.div>
          )}

          {/* Verification Tab */}
          {activeTab === "verification" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
              <h2 className="text-xl font-bold text-foreground mb-4">Expert Verification</h2>

              <div className="bg-card border border-border rounded-xl p-6 max-w-2xl space-y-6">
                <div className="flex flex-wrap items-center gap-3">
                  {profile?.is_verified_expert ? (
                    <>
                      <BadgeCheck className="w-6 h-6 text-sprint" />
                      <p className="font-medium text-card-foreground">
                        You're a verified expert.
                      </p>
                      <Badge>Verified</Badge>
                    </>
                  ) : verificationLoading ? (
                    <p className="text-muted-foreground">Loading verification status…</p>
                  ) : verificationRequest ? (
                    <>
                      <ShieldCheck className="w-6 h-6 text-muted-foreground" />
                      <p className="font-medium text-card-foreground">Request status</p>
                      <Badge variant={statusBadgeVariant(verificationRequest.status)}>
                        {verificationRequest.status || "pending"}
                      </Badge>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-6 h-6 text-muted-foreground" />
                      <p className="text-muted-foreground">
                        You haven't requested verification yet.
                      </p>
                    </>
                  )}
                </div>

                {verificationRequest && (
                  <div className="text-sm text-muted-foreground space-y-1">
                    {verificationRequest.requested_at && (
                      <p>
                        Requested{" "}
                        {new Date(verificationRequest.requested_at).toLocaleDateString()}
                      </p>
                    )}
                    {verificationRequest.reviewed_at && (
                      <p>
                        Reviewed{" "}
                        {new Date(verificationRequest.reviewed_at).toLocaleDateString()}
                      </p>
                    )}
                    {verificationRequest.documents_url && (
                      <p>
                        Documents:{" "}
                        <a
                          href={verificationRequest.documents_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sprint hover:underline break-all"
                        >
                          {verificationRequest.documents_url}
                        </a>
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="documents-url">Verification documents URL</Label>
                  <Input
                    id="documents-url"
                    type="url"
                    placeholder="https://… (link to your credentials / ID documents)"
                    value={documentsUrl}
                    onChange={(e) => setDocumentsUrl(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Paste a shareable link to your documents. Submitting again
                    updates your existing request and resets it to pending.
                  </p>
                </div>
                <Button
                  variant="sprint"
                  onClick={handleVerificationSubmit}
                  disabled={verificationMutation.isPending}
                >
                  {verificationMutation.isPending
                    ? "Submitting..."
                    : verificationRequest
                      ? "Update Verification Request"
                      : "Request Verification"}
                </Button>
              </div>
            </motion.div>
          )}
        </div>
      </main>

      {/* Edit Course Dialog */}
      <Dialog
        open={!!editingCourse}
        onOpenChange={(open) => {
          if (!open) setEditingCourse(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Course</DialogTitle>
            <DialogDescription>Update your course details.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-title">Title *</Label>
              <Input
                id="edit-title"
                value={editForm.title}
                onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-description">Description</Label>
              <Textarea
                id="edit-description"
                rows={4}
                value={editForm.description}
                onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-price">Price (USD, 0 = free)</Label>
                <Input
                  id="edit-price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.price}
                  onChange={(e) => setEditForm((f) => ({ ...f, price: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-category">Category</Label>
                <Input
                  id="edit-category"
                  value={editForm.category}
                  onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-thumbnail">Thumbnail URL</Label>
              <Input
                id="edit-thumbnail"
                type="url"
                placeholder="https://…"
                value={editForm.thumbnail_url}
                onChange={(e) => setEditForm((f) => ({ ...f, thumbnail_url: e.target.value }))}
              />
            </div>
            <label className="flex items-center gap-3 text-sm text-foreground">
              <Checkbox
                checked={editForm.is_practical}
                onCheckedChange={(checked) =>
                  setEditForm((f) => ({ ...f, is_practical: checked === true }))
                }
              />
              Practical course (students submit work for grading)
            </label>
            <label className="flex items-center gap-3 text-sm text-foreground">
              <Checkbox
                checked={editForm.is_published}
                onCheckedChange={(checked) =>
                  setEditForm((f) => ({ ...f, is_published: checked === true }))
                }
              />
              Published
            </label>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingCourse(null)}>
              Cancel
            </Button>
            <Button
              variant="sprint"
              onClick={handleEditSubmit}
              disabled={editCourseMutation.isPending}
            >
              {editCourseMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Course Confirmation */}
      <AlertDialog
        open={!!deletingCourse}
        onOpenChange={(open) => {
          if (!open) setDeletingCourse(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this course?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deletingCourse?.title}" will be permanently deleted. This cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteCourseMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deletingCourse) deleteCourseMutation.mutate(deletingCourse.id);
              }}
            >
              {deleteCourseMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Request Withdrawal Dialog */}
      <Dialog open={withdrawalOpen} onOpenChange={setWithdrawalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Withdrawal</DialogTitle>
            <DialogDescription>
              Available balance: ${availableBalance.toFixed(2)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="withdrawal-amount">Amount (USD)</Label>
            <Input
              id="withdrawal-amount"
              type="number"
              min="0"
              step="0.01"
              max={availableBalance}
              placeholder="0.00"
              value={withdrawalAmount}
              onChange={(e) => setWithdrawalAmount(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWithdrawalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="sprint"
              onClick={handleWithdrawalSubmit}
              disabled={withdrawalMutation.isPending}
            >
              {withdrawalMutation.isPending ? "Requesting..." : "Request Withdrawal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Grading Dialog */}
      <Dialog
        open={!!selectedSubmission}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedSubmission(null);
            setFeedback("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selectedSubmission?.status === "pending"
                ? "Grade Submission"
                : "Re-grade Submission"}
            </DialogTitle>
            <DialogDescription>
              Review the student's work and provide feedback
            </DialogDescription>
          </DialogHeader>

          {selectedSubmission && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-muted-foreground">Student</p>
                <p className="font-medium">
                  {selectedSubmission.student?.full_name || selectedSubmission.student?.email}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Course</p>
                <p className="font-medium">{selectedSubmission.course?.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <p className="text-sm text-muted-foreground">Current status</p>
                <Badge variant={statusBadgeVariant(selectedSubmission.status)}>
                  {selectedSubmission.status}
                </Badge>
                <a
                  href={selectedSubmission.file_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-sprint hover:underline ml-auto"
                >
                  Download submission
                </a>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-2">Feedback (optional)</p>
                <Textarea
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Provide constructive feedback..."
                  rows={4}
                />
              </div>
              <div className="flex gap-3">
                <Button
                  variant="outline"
                  className="flex-1 border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
                  disabled={gradeSubmissionMutation.isPending}
                  onClick={() =>
                    gradeSubmissionMutation.mutate({
                      submissionId: selectedSubmission.id,
                      status: "fail",
                      feedback,
                    })
                  }
                >
                  <XCircle className="w-4 h-4 mr-2" />
                  Fail
                </Button>
                <Button
                  variant="sprint"
                  className="flex-1"
                  disabled={gradeSubmissionMutation.isPending}
                  onClick={() =>
                    gradeSubmissionMutation.mutate({
                      submissionId: selectedSubmission.id,
                      status: "pass",
                      feedback,
                    })
                  }
                >
                  <CheckCircle className="w-4 h-4 mr-2" />
                  Pass
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
