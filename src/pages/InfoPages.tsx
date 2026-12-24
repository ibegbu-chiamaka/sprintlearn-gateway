import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { BookOpen, Check, Loader2, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export type InfoSlug =
  | "pricing" | "enterprise" | "about" | "careers" | "blog" | "press"
  | "help" | "contact" | "privacy" | "terms" | "cookies";

function Layout({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Navbar />
      <main className="pt-24 pb-16 flex-1">
        <div className="container px-4 max-w-3xl">
          <h1 className="text-4xl font-bold text-foreground mb-3">{title}</h1>
          {intro && <p className="text-lg text-muted-foreground mb-8">{intro}</p>}
          <div className="space-y-8 text-muted-foreground leading-relaxed">{children}</div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-foreground mb-2">{heading}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/**
 * Contact form backed by the public.contact_messages table. Submissions are
 * stored in Supabase and read from the admin dashboard inbox — no email is
 * sent (there is no Resend account / verified domain yet), so admins reply
 * from their own email app. Requires migration
 * 20261224200000_contact_messages.sql; until it is applied, submissions
 * fail honestly instead of pretending to succeed.
 */
interface ContactMessageInsert {
  name: string;
  email: string;
  subject: string | null;
  message: string;
  source: string;
  user_id: string | null;
}

function ContactForm({
  defaultSubject = "",
  source = "contact",
}: {
  defaultSubject?: string;
  source?: string;
}) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState(defaultSubject);
  const [message, setMessage] = useState("");
  // Honeypot: hidden from humans; bots that fill it get a fake success and
  // nothing is inserted.
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const validate = () => {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Please enter your name.";
    else if (name.trim().length > 120) next.name = "Name must be 120 characters or fewer.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Please enter a valid email address.";
    else if (email.trim().length > 254) next.email = "Email must be 254 characters or fewer.";
    if (!subject.trim()) next.subject = "Please add a subject.";
    else if (subject.trim().length > 200) next.subject = "Subject must be 200 characters or fewer.";
    if (message.trim().length < 10) next.message = "Please write a message of at least 10 characters.";
    else if (message.trim().length > 5000) next.message = "Message must be 5,000 characters or fewer.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    const trimmedEmail = email.trim();
    if (website.trim()) {
      // Honeypot filled: behave as if it worked, store nothing.
      setSentTo(trimmedEmail);
      return;
    }

    setSending(true);
    try {
      // contact_messages is not in the generated Database types yet.
      const client = supabase as unknown as {
        from: (table: string) => {
          insert: (row: ContactMessageInsert) => Promise<{ error: { message: string } | null }>;
        };
      };
      const { error } = await client.from("contact_messages").insert({
        name: name.trim(),
        email: trimmedEmail,
        subject: subject.trim() || null,
        message: message.trim(),
        source,
        user_id: user?.id ?? null,
      });
      if (error) throw error;
      setSentTo(trimmedEmail);
      setName("");
      setEmail("");
      setSubject(defaultSubject);
      setMessage("");
      setErrors({});
      toast.success("Message sent — thank you for writing to us.");
    } catch (error) {
      console.error("Failed to send contact message:", error);
      setSubmitError(
        "We couldn't send your message right now. Please try again in a little while — your text is still here, so nothing is lost."
      );
      toast.error("Couldn't send your message. Please try again later.");
    } finally {
      setSending(false);
    }
  };

  const fieldError = (key: string) =>
    errors[key] ? <p className="text-sm text-destructive mt-1">{errors[key]}</p> : null;

  if (sentTo) {
    return (
      <div className="border border-border rounded-xl p-5 bg-card space-y-3">
        <p className="flex items-center gap-2 text-foreground font-medium">
          <Check className="w-5 h-5 text-success" /> Message sent
        </p>
        <p className="text-sm">
          Thanks for getting in touch — we&apos;ll get back to you at{" "}
          <span className="font-medium text-foreground">{sentTo}</span>.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setSentTo(null)}>
          Send another message
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="border border-border rounded-xl p-5 bg-card space-y-4">
      <p className="text-sm">
        Send us a message and it will land in our inbox — we&apos;ll reply to the email address you give us.
      </p>
      <div>
        <Label htmlFor="contact-name">Your name</Label>
        <Input id="contact-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} disabled={sending} />
        {fieldError("name")}
      </div>
      <div>
        <Label htmlFor="contact-email">Your email</Label>
        <Input id="contact-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} disabled={sending} />
        {fieldError("email")}
      </div>
      <div>
        <Label htmlFor="contact-subject">Subject</Label>
        <Input id="contact-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} disabled={sending} />
        {fieldError("subject")}
      </div>
      <div>
        <Label htmlFor="contact-message">Message</Label>
        <Textarea id="contact-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={6} maxLength={5000} disabled={sending} />
        {fieldError("message")}
      </div>
      {/* Honeypot — visually hidden, not for humans */}
      <div className="hidden" aria-hidden="true">
        <Label htmlFor="contact-website">Website</Label>
        <Input
          id="contact-website"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          autoComplete="off"
          tabIndex={-1}
        />
      </div>
      {submitError && (
        <p className="text-sm text-destructive border border-destructive/30 bg-destructive/5 rounded-lg px-3 py-2">
          {submitError}
        </p>
      )}
      <Button type="submit" variant="sprint" disabled={sending}>
        {sending ? (
          <><Loader2 className="w-4 h-4 animate-spin" /> Sending…</>
        ) : (
          <><Send className="w-4 h-4" /> Send message</>
        )}
      </Button>
    </form>
  );
}

function PricingPage() {
  const tiers = [
    {
      name: "Free courses",
      price: "Free",
      points: ["Enroll instantly after creating an account", "Full access to the course modules and quizzes", "Progress tracking on your student dashboard"],
    },
    {
      name: "Paid courses",
      price: "Set by the instructor",
      points: ["Price is shown on each course card and detail page", "Checkout is coming in the payment phase — paid courses can't be enrolled in until then", "No charge is taken while checkout is unavailable"],
    },
    {
      name: "Instructors",
      price: "Free to publish",
      points: ["Create and publish courses from the instructor dashboard", "Set your own price, including free", "Payouts arrive with the payment phase"],
    },
  ];
  return (
    <Layout title="Pricing" intro="Simple, per-course pricing. Free courses are free forever; paid courses show their price up front.">
      <div className="grid sm:grid-cols-3 gap-4">
        {tiers.map((tier) => (
          <div key={tier.name} className="border border-border rounded-xl p-5 bg-card">
            <h2 className="font-semibold text-card-foreground">{tier.name}</h2>
            <p className="text-2xl font-bold text-foreground my-2">{tier.price}</p>
            <ul className="space-y-2 text-sm">
              {tier.points.map((point) => (
                <li key={point} className="flex gap-2"><Check className="w-4 h-4 text-success shrink-0 mt-0.5" />{point}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Section heading="How payment works right now">
        <p>
          Payment is being built as its own phase. Until checkout launches, you can browse every course and
          enroll in free ones, but paid courses show a &ldquo;checkout coming soon&rdquo; notice instead of
          enrolling you — we&apos;d rather be upfront than take you through a checkout that doesn&apos;t exist yet.
        </p>
        <p>There are no subscriptions and no hidden fees on free courses.</p>
      </Section>
      <Link to="/courses"><Button variant="sprint">Browse courses</Button></Link>
    </Layout>
  );
}

function EnterprisePage() {
  return (
    <Layout title="SkillSprint for Teams" intro="Train your team with expert-led courses and hands-on practical work.">
      <Section heading="What teams get">
        <p>
          Your team members learn on the same platform as individual students: structured modules, video
          sessions, quizzes that check understanding, and practical assignments for courses that need
          hands-on work. Instructors can build courses tailored to the skills your organisation needs.
        </p>
      </Section>
      <Section heading="Where we are">
        <p>
          Dedicated team features — bulk seats, admin reporting, and invoicing — are on the roadmap rather
          than live today. If you&apos;re interested in training a team on SkillSprint, tell us what you
          need and we&apos;ll talk through what&apos;s possible now and what&apos;s coming.
        </p>
      </Section>
      <ContactForm defaultSubject="SkillSprint for my team" source="enterprise" />
    </Layout>
  );
}

function AboutPage() {
  return (
    <Layout title="About SkillSprint" intro="A learning platform built to help people learn faster, without the fluff.">
      <Section heading="What we do">
        <p>
          SkillSprint connects students with instructors who teach practical, career-relevant skills.
          Courses are broken into modules with video sessions, quizzes to check understanding as you go,
          and — for practical courses — assignments you complete and submit for review.
        </p>
        <p>
          Students track their progress from a personal dashboard; instructors build and publish courses
          from theirs, and can offer them free or paid.
        </p>
      </Section>
      <Section heading="How we think about learning">
        <p>
          Short, focused sessions beat marathon lectures. Checking understanding early beats discovering
          gaps at the end. And doing the work — not just watching — is what makes a skill stick. That&apos;s
          why quizzes and practical submissions are built into the platform rather than bolted on.
        </p>
      </Section>
      <div className="flex flex-wrap gap-3">
        <Link to="/courses"><Button variant="sprint">Browse courses</Button></Link>
        <Link to="/auth?mode=signup&role=instructor"><Button variant="outline">Become an instructor</Button></Link>
      </div>
    </Layout>
  );
}

function CareersPage() {
  return (
    <Layout title="Careers" intro="Help us build a faster way to learn.">
      <Section heading="Open roles">
        <p>
          We don&apos;t have any openings listed right now. This page is where roles will appear when we&apos;re
          hiring, so check back — or introduce yourself below if you think you&apos;d be a great fit for a
          future role.
        </p>
      </Section>
      <Section heading="Teach instead">
        <p>
          The fastest way to work with SkillSprint today is as an instructor: publish a course, reach
          students, and help shape what the platform becomes.
        </p>
        <Link to="/auth?mode=signup&role=instructor"><Button variant="outline">Become an instructor</Button></Link>
      </Section>
      <ContactForm defaultSubject="Working at SkillSprint" source="careers" />
    </Layout>
  );
}

function BlogPage() {
  return (
    <Layout title="Blog" intro="Notes on learning, teaching, and building SkillSprint.">
      <div className="text-center py-16 bg-muted rounded-xl">
        <BookOpen className="w-14 h-14 text-muted-foreground mx-auto mb-4" />
        <h2 className="text-xl font-semibold text-foreground mb-2">No posts yet</h2>
        <p className="mb-6">We&apos;re focused on the platform first. In the meantime, the best reading on SkillSprint is a course.</p>
        <Link to="/courses"><Button variant="sprint">Browse courses</Button></Link>
      </div>
    </Layout>
  );
}

function PressPage() {
  return (
    <Layout title="Press" intro="Information for journalists and partners.">
      <Section heading="About SkillSprint">
        <p>
          SkillSprint is a learning platform for students and instructors. Students enroll in expert-led
          video and practical courses, complete quizzes and assignments, and track their progress;
          instructors create and publish courses, free or paid, from their own dashboard.
        </p>
      </Section>
      <Section heading="Media enquiries">
        <p>
          We don&apos;t have a press kit or published media contact yet. Use the form below and include your
          outlet and deadline, and we&apos;ll get back to you.
        </p>
      </Section>
      <ContactForm defaultSubject="Press enquiry" source="press" />
    </Layout>
  );
}

function HelpPage() {
  const faqs = [
    {
      q: "How do I enroll in a course?",
      a: "Create a free account, then use the Enroll button on any free course. It will appear on your student dashboard straight away.",
    },
    {
      q: "Why can't I enroll in a paid course?",
      a: "Checkout is being built in a dedicated payment phase. Until it launches, paid courses show their price and curriculum but can't be enrolled in — you won't be charged anything in the meantime.",
    },
    {
      q: "How do quizzes and practical assignments work?",
      a: "Modules can end with a quiz that checks your understanding. Practical courses add assignments you upload for your instructor to review.",
    },
    {
      q: "How do I become an instructor?",
      a: "Sign up with the instructor role, then use the course builder on your instructor dashboard to create modules, sessions, and quizzes before publishing.",
    },
    {
      q: "I forgot my password. What do I do?",
      a: "Use the password reset option on the login page and follow the link we email you.",
    },
  ];
  return (
    <Layout title="Help Center" intro="Answers to the questions we hear most.">
      <div className="space-y-4">
        {faqs.map((faq) => (
          <div key={faq.q} className="border border-border rounded-xl p-5 bg-card">
            <h2 className="font-semibold text-card-foreground mb-1">{faq.q}</h2>
            <p className="text-sm">{faq.a}</p>
          </div>
        ))}
      </div>
      <Section heading="Still stuck?">
        <p>Send us the details — what you were trying to do, and any error message you saw — using the form below.</p>
      </Section>
      <ContactForm defaultSubject="Help request" source="help" />
    </Layout>
  );
}

function ContactPage() {
  return (
    <Layout title="Contact Us" intro="Questions, feedback, or partnership ideas — we'd like to hear them.">
      <Section heading="Before you write">
        <p>
          Many answers are already in the <Link to="/help" className="text-sprint underline underline-offset-4">Help Center</Link>,
          including how enrollment and paid-course checkout currently work. For questions about a specific
          course, your instructor is usually the fastest route.
        </p>
      </Section>
      <ContactForm source="contact" />
    </Layout>
  );
}

function PrivacyPage() {
  return (
    <Layout title="Privacy Policy" intro="How SkillSprint handles your information.">
      <Section heading="What we collect">
        <p>
          When you create an account we store your name, email address, and role (student or instructor),
          along with anything you add to your profile. As you learn, we store your enrollments, session
          progress, quiz attempts, and any practical work you submit. Instructors&apos; course content is
          stored so it can be shown to enrolled students.
        </p>
      </Section>
      <Section heading="How we use it">
        <p>
          We use this information to run the platform: signing you in, showing your courses and progress,
          letting instructors review submissions, and sending account and enrollment emails. We do not
          sell your personal information.
        </p>
      </Section>
      <Section heading="Where it lives">
        <p>
          Account and course data is stored with our database and authentication provider, Supabase, and
          access is restricted with row-level security so students and instructors only see data they are
          entitled to. Transactional email is sent through our email provider.
        </p>
      </Section>
      <Section heading="Your choices">
        <p>
          You can update your profile from Settings at any time. To ask about the data we hold on you, or
          to request deletion of your account, contact us through the <Link to="/contact" className="text-sprint underline underline-offset-4">contact page</Link>.
        </p>
      </Section>
      <Section heading="Changes">
        <p>If this policy changes materially, we&apos;ll update this page and note the change here.</p>
      </Section>
    </Layout>
  );
}

function TermsPage() {
  return (
    <Layout title="Terms of Service" intro="The agreement between you and SkillSprint.">
      <Section heading="Your account">
        <p>
          You need an account to enroll in or publish courses. Keep your login details to yourself and let
          us know if you believe your account has been used without permission. You&apos;re responsible for
          activity that happens under your account.
        </p>
      </Section>
      <Section heading="Courses and content">
        <p>
          Instructors are responsible for the courses they publish and confirm they have the rights to the
          material they upload. Enrolling in a course gives you access to learn from it; it doesn&apos;t
          transfer ownership of the content, and you may not redistribute course material.
        </p>
      </Section>
      <Section heading="Paid courses">
        <p>
          Some courses carry a price set by the instructor. Checkout is not yet available, so paid courses
          cannot currently be purchased or enrolled in. When payment launches, the price shown at checkout
          will be the price you pay, and any refund terms will be stated before you buy.
        </p>
      </Section>
      <Section heading="Acceptable use">
        <p>
          Don&apos;t misuse the platform: no attempting to access other users&apos; accounts or data, no
          uploading unlawful or infringing content, and no interfering with the service. We may suspend
          accounts that break these rules.
        </p>
      </Section>
      <Section heading="Availability and liability">
        <p>
          We work to keep SkillSprint available and accurate, but the service is provided &ldquo;as is&rdquo;
          and course content is the responsibility of its instructor. To the extent permitted by law, our
          liability is limited to amounts you have paid us.
        </p>
      </Section>
      <Section heading="Changes">
        <p>We may update these terms as the platform grows. Continuing to use SkillSprint after a change means you accept the updated terms.</p>
      </Section>
    </Layout>
  );
}

function CookiesPage() {
  return (
    <Layout title="Cookie Policy" intro="What SkillSprint stores in your browser, and why.">
      <Section heading="Essential storage">
        <p>
          SkillSprint uses browser storage to keep you signed in and to remember basic preferences. Our
          authentication provider stores a session token locally so you don&apos;t have to log in on every
          page. Without this storage, core features like your dashboard won&apos;t work.
        </p>
      </Section>
      <Section heading="What we don't do">
        <p>
          We don&apos;t use advertising cookies, and we don&apos;t sell browsing data. If we add analytics
          or other non-essential cookies in future, we&apos;ll update this page first.
        </p>
      </Section>
      <Section heading="Managing storage">
        <p>
          You can clear site data for SkillSprint in your browser settings at any time; you&apos;ll simply
          be signed out and asked to log in again.
        </p>
      </Section>
    </Layout>
  );
}

const PAGES: Record<InfoSlug, () => ReactNode> = {
  pricing: PricingPage,
  enterprise: EnterprisePage,
  about: AboutPage,
  careers: CareersPage,
  blog: BlogPage,
  press: PressPage,
  help: HelpPage,
  contact: ContactPage,
  privacy: PrivacyPage,
  terms: TermsPage,
  cookies: CookiesPage,
};

export default function InfoPage({ slug }: { slug: InfoSlug }) {
  const Page = PAGES[slug] ?? AboutPage;
  return <Page />;
}

