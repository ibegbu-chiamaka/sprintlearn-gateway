import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { BookOpen, Plus, DollarSign, Users, FileCheck, ChevronRight, Zap, LogOut, User, LayoutDashboard, BadgeCheck, Download, CheckCircle, XCircle } from "lucide-react";

type Course = { id: string; title: string; thumbnail_url: string | null; is_published: boolean | null };
type Submission = { id: string; student_id: string; course_id: string; file_url: string; file_name: string | null; status: string | null; submitted_at: string | null; feedback: string | null; profiles: { full_name: string | null } | null; courses: { title: string } | null };
type Withdrawal = { id: string; amount: number; status: string | null; requested_at: string | null };

export default function InstructorDashboard() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("overview");
  const [courses, setCourses] = useState<Course[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [revenue, setRevenue] = useState<{ amount: number; course_id: string }[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [studentsByCourse, setStudentsByCourse] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({});
  const [profileName, setProfileName] = useState(profile?.full_name ?? "");
  const [profileBio, setProfileBio] = useState(profile?.bio ?? "");
  const [withdrawAmount, setWithdrawAmount] = useState("");

  const load = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    const [{ data: courseRows, error: courseError }, { data: submissionRows, error: submissionError }, { data: revenueRows }, { data: withdrawalRows }] = await Promise.all([
      supabase.from("courses").select("id,title,thumbnail_url,is_published").eq("instructor_id", profile.id).order("created_at", { ascending: false }),
      supabase.from("practical_submissions").select("id,student_id,course_id,file_url,file_name,status,submitted_at,feedback,profiles(full_name),courses(title)").eq("status", "pending").order("submitted_at", { ascending: true }),
      supabase.from("instructor_revenue").select("amount,course_id").eq("instructor_id", profile.id),
      supabase.from("withdrawal_requests").select("id,amount,status,requested_at").eq("instructor_id", profile.id).order("requested_at", { ascending: false }),
    ]);
    if (courseError || submissionError) toast({ title: "Dashboard data unavailable", description: courseError?.message ?? submissionError?.message, variant: "destructive" });
    const courseList = courseRows ?? [];
    const courseIds = courseList.map((course) => course.id);
    const { data: enrollmentRows } = courseIds.length ? await supabase.from("enrollments").select("course_id").in("course_id", courseIds) : { data: [] };
    const countMap: Record<string, number> = {};
    for (const enrollment of enrollmentRows ?? []) countMap[enrollment.course_id] = (countMap[enrollment.course_id] ?? 0) + 1;
    const pending = (submissionRows ?? []).filter((row) => courseIds.includes(row.course_id)) as unknown as Submission[];
    setCourses(courseList);
    setSubmissions(pending);
    setRevenue(revenueRows ?? []);
    setWithdrawals((withdrawalRows ?? []) as Withdrawal[]);
    setStudentsByCourse(countMap);
    setLoading(false);
  }, [profile]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setProfileName(profile?.full_name ?? ""); setProfileBio(profile?.bio ?? ""); }, [profile?.full_name, profile?.bio]);

  const totalRevenue = revenue.reduce((sum, row) => sum + Number(row.amount), 0);
  const totalStudents = Object.values(studentsByCourse).reduce((sum, count) => sum + count, 0);
  const reservedWithdrawals = withdrawals.filter((request) => request.status === "pending" || request.status === "approved").reduce((sum, request) => sum + Number(request.amount), 0);
  const availableBalance = Math.max(0, totalRevenue - reservedWithdrawals);
  const visibleCourses = activeTab === "courses" ? courses : courses.slice(0, 3);
  const visibleSubmissions = activeTab === "grading" ? submissions : submissions.slice(0, 3);
  const showCourses = activeTab === "overview" || activeTab === "courses";
  const showGrading = activeTab === "overview" || activeTab === "grading";

  const handleDownload = async (submission: Submission) => {
    const { data, error } = await supabase.storage.from("practical-projects").createSignedUrl(submission.file_url, 300, { download: submission.file_name || true });
    if (error || !data?.signedUrl) { toast({ title: "Download unavailable", description: error?.message, variant: "destructive" }); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  const handleGrade = async (submission: Submission, result: "pass" | "fail") => {
    const { error } = await supabase.from("practical_submissions").update({ status: result, feedback: feedbacks[submission.id]?.trim() || null, reviewed_at: new Date().toISOString() }).eq("id", submission.id);
    if (error) { toast({ title: "Review could not be saved", description: error.message, variant: "destructive" }); return; }
    toast({ title: result === "pass" ? "Submission approved" : "Submission needs changes" });
    await load();
  };

  const saveProfile = async () => {
    if (!profile) return;
    const { error } = await supabase.from("profiles").update({ full_name: profileName.trim(), bio: profileBio.trim() }).eq("id", profile.id);
    toast(error ? { title: "Profile could not be saved", description: error.message, variant: "destructive" } : { title: "Profile saved" });
  };

  const requestWithdrawal = async () => {
    if (!profile) return;
    const amount = Number(withdrawAmount);
    if (!(amount > 0) || amount > availableBalance) { toast({ title: "Enter an available amount", description: "The request cannot exceed unrequested earnings.", variant: "destructive" }); return; }
    const { error } = await supabase.from("withdrawal_requests").insert({ instructor_id: profile.id, amount, status: "pending" });
    if (error) { toast({ title: "Request not submitted", description: error.message, variant: "destructive" }); return; }
    setWithdrawAmount("");
    toast({ title: "Withdrawal request submitted" });
    await load();
  };

  const navItems = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "courses", label: "My Courses", icon: BookOpen },
    { id: "grading", label: "Grading Queue", icon: FileCheck },
    { id: "revenue", label: "Revenue", icon: DollarSign },
    { id: "profile", label: "Profile", icon: User },
  ];

  return <div className="min-h-screen bg-background lg:flex">
    <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar lg:flex lg:flex-col">
      <div className="border-b border-sidebar-border p-6"><Link to="/" className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center bg-sprint"><Zap className="h-5 w-5 text-sprint-foreground"/></span><span className="text-xl font-bold text-sidebar-foreground">Skill<span className="text-sprint">Sprint</span></span></Link></div>
      <nav className="flex-1 space-y-1 p-4">{navItems.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setActiveTab(id)} className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${activeTab === id ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/50"}`}><Icon className="h-5 w-5"/>{label}{id === "grading" && submissions.length > 0 && <span className="ml-auto bg-sprint px-2 py-0.5 text-xs text-sprint-foreground">{submissions.length}</span>}</button>)}</nav>
      <div className="border-t border-sidebar-border p-4"><div className="mb-4 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center bg-sidebar-accent"><BookOpen className="h-5 w-5 text-sidebar-accent-foreground"/></div><div className="min-w-0 flex-1"><p className="flex items-center gap-2 truncate text-sm font-medium text-sidebar-foreground">{profile?.full_name || "Instructor"}{profile?.is_verified_expert && <BadgeCheck className="h-4 w-4 shrink-0 text-sprint"/>}</p><p className="truncate text-xs text-sidebar-foreground/60">{user?.email}</p></div></div><Button variant="ghost" size="sm" className="w-full justify-start text-sidebar-foreground/70" onClick={() => void signOut()}><LogOut className="mr-2 h-4 w-4"/>Sign Out</Button></div>
    </aside>
    <main className="min-w-0 flex-1 overflow-auto">
      <header className="sticky top-0 z-10 border-b border-border bg-background/90 px-4 py-4 backdrop-blur-lg sm:px-6"><div className="flex items-center justify-between gap-4"><div><h1 className="text-2xl font-bold">Instructor Dashboard</h1><p className="text-sm text-muted-foreground">Manage your courses and track your success</p></div><Button variant="sprint" onClick={() => navigate("/dashboard/instructor/courses/new")}><Plus className="mr-2 h-4 w-4"/>Create Course</Button></div><nav className="mt-4 flex gap-2 overflow-x-auto lg:hidden">{navItems.map(({ id, label }) => <Button key={id} variant={activeTab === id ? "secondary" : "ghost"} size="sm" onClick={() => setActiveTab(id)}>{label}</Button>)}</nav></header>
      <div className="p-4 sm:p-6">
        {activeTab === "overview" && <motion.div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}><Stat icon={<BookOpen className="h-5 w-5 text-sprint"/>} value={loading ? "—" : String(courses.length)} label="Total Courses"/><Stat icon={<Users className="h-5 w-5 text-primary"/>} value={loading ? "—" : totalStudents.toLocaleString()} label="Total Students"/><Stat icon={<DollarSign className="h-5 w-5 text-success"/>} value={`$${totalRevenue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} label="Total Revenue"/><Stat icon={<FileCheck className="h-5 w-5 text-warning"/>} value={loading ? "—" : String(submissions.length)} label="Pending Reviews"/></motion.div>}
        {showCourses && <section className="mb-8"><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">My Courses</h2>{activeTab !== "courses" && <Button variant="ghost" size="sm" onClick={() => setActiveTab("courses")}>View All <ChevronRight className="ml-1 h-4 w-4"/></Button>}</div>{loading ? <p className="py-8 text-center text-muted-foreground">Loading courses…</p> : visibleCourses.length === 0 ? <div className="border-y border-border py-12 text-center"><p className="text-muted-foreground">No courses yet.</p><Button variant="sprint" className="mt-4" onClick={() => navigate("/dashboard/instructor/courses/new")}>Create your first course</Button></div> : <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{visibleCourses.map((course) => <Link key={course.id} to={`/dashboard/instructor/courses/${course.id}`} className="block overflow-hidden border border-border bg-card transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><div className="relative aspect-video bg-muted"><img src={course.thumbnail_url || "/placeholder.svg"} alt={course.title} className="h-full w-full object-cover"/><span className="absolute right-3 top-3 bg-background/90 px-2 py-1 text-xs">{course.is_published ? "Published" : "Draft"}</span></div><div className="p-4"><h3 className="mb-3 truncate font-semibold">{course.title}</h3><div className="flex items-center justify-between text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><Users className="h-4 w-4"/>{studentsByCourse[course.id] ?? 0}</span><span className="inline-flex items-center gap-1 text-success"><DollarSign className="h-4 w-4"/>{revenue.filter((row) => row.course_id === course.id).reduce((sum, row) => sum + Number(row.amount), 0).toLocaleString()}</span></div></div></Link>)}</div>}</section>}
        {showGrading && <section><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">Grading Queue</h2>{activeTab !== "grading" && <Button variant="ghost" size="sm" onClick={() => setActiveTab("grading")}>View All <ChevronRight className="ml-1 h-4 w-4"/></Button>}</div>{visibleSubmissions.length === 0 ? <div className="border-y border-border py-10 text-center text-sm text-muted-foreground">No pending submissions. You're all caught up.</div> : <div className="divide-y divide-border border-y border-border">{visibleSubmissions.map((submission) => <article key={submission.id} className="py-5"><div className="flex flex-wrap items-start justify-between gap-4"><div className="flex min-w-0 items-center gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center bg-muted"><User className="h-5 w-5 text-muted-foreground"/></div><div className="min-w-0"><p className="font-medium">{submission.profiles?.full_name || "Student"}</p><p className="truncate text-sm text-muted-foreground">{submission.courses?.title || "Course"}</p></div></div><div className="flex items-center gap-2"><div className="mr-2 min-w-0 text-right"><p className="text-xs text-muted-foreground">{submission.submitted_at ? formatDistanceToNow(new Date(submission.submitted_at), { addSuffix: true }) : "Recently"}</p><p className="max-w-40 truncate text-xs">{submission.file_name || "Project file"}</p></div><Button variant="outline" size="icon" onClick={() => void handleDownload(submission)} aria-label="Download submission"><Download className="h-4 w-4"/></Button></div></div><Textarea className="mt-4" placeholder="Feedback for the student (optional)" value={feedbacks[submission.id] ?? ""} onChange={(event) => setFeedbacks((current) => ({ ...current, [submission.id]: event.target.value }))}/><div className="mt-3 flex justify-end gap-2"><Button variant="destructive" size="sm" onClick={() => void handleGrade(submission, "fail")}><XCircle className="mr-1 h-4 w-4"/>Request changes</Button><Button variant="sprint" size="sm" onClick={() => void handleGrade(submission, "pass")}><CheckCircle className="mr-1 h-4 w-4"/>Pass</Button></div></article>)}</div>}</section>}
        {activeTab === "revenue" && <section><h2 className="mb-5 text-xl font-bold">Revenue</h2><div className="mb-6 grid gap-4 sm:grid-cols-2"><Stat icon={<DollarSign className="h-5 w-5 text-success"/>} value={`$${totalRevenue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} label="Total earned"/><Stat icon={<DollarSign className="h-5 w-5 text-sprint"/>} value={`$${availableBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} label="Available to request"/></div><div className="flex flex-wrap items-end gap-3 border-y border-border py-5"><div><Label htmlFor="withdraw-amount">Withdrawal amount (USD)</Label><Input id="withdraw-amount" type="number" min="0.01" step="0.01" value={withdrawAmount} onChange={(event) => setWithdrawAmount(event.target.value)} className="mt-1 w-56"/></div><Button variant="sprint" onClick={() => void requestWithdrawal()}>Request withdrawal</Button></div><h3 className="mt-6 font-semibold">Requests</h3><div className="divide-y divide-border">{withdrawals.length ? withdrawals.map((request) => <div key={request.id} className="flex justify-between py-3 text-sm"><span>{request.requested_at ? formatDistanceToNow(new Date(request.requested_at), { addSuffix: true }) : "Recently"}</span><span>${Number(request.amount).toFixed(2)} · <span className="capitalize">{request.status}</span></span></div>) : <p className="py-5 text-sm text-muted-foreground">No withdrawal requests yet.</p>}</div></section>}
        {activeTab === "profile" && <section className="max-w-xl"><h2 className="mb-4 text-xl font-bold">Instructor profile</h2><div className="space-y-4"><div><Label htmlFor="instructor-name">Full name</Label><Input id="instructor-name" className="mt-1" value={profileName} onChange={(event) => setProfileName(event.target.value)}/></div><div><Label htmlFor="instructor-bio">Bio</Label><Textarea id="instructor-bio" className="mt-1" value={profileBio} onChange={(event) => setProfileBio(event.target.value)}/></div><Button variant="sprint" onClick={() => void saveProfile()}>Save profile</Button></div></section>}
      </div>
    </main>
  </div>;
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return <div className="flex items-center gap-4 border border-border bg-card p-5"><div className="grid h-11 w-11 shrink-0 place-items-center bg-muted">{icon}</div><div className="min-w-0"><p className="truncate text-xl font-bold">{value}</p><p className="text-sm text-muted-foreground">{label}</p></div></div>;
}
