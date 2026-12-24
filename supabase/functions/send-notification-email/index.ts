import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { Resend } from "npm:resend@2.0.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type NotificationType = 
  | "verification_approved"
  | "verification_rejected"
  | "course_enrollment"
  | "withdrawal_approved"
  | "withdrawal_rejected";

interface NotificationRequest {
  type: NotificationType;
  recipientEmail: string;
  recipientName?: string;
  data?: Record<string, unknown>;
}

const ALLOWED_TYPES: NotificationType[] = [
  "verification_approved",
  "verification_rejected",
  "course_enrollment",
  "withdrawal_approved",
  "withdrawal_rejected",
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Escape user-provided values before interpolating them into HTML. */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain-text values (e.g. subjects) still must not carry line breaks. */
function plainText(value: unknown): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

function getEmailContent(
  type: NotificationType,
  recipientName: string,
  data: Record<string, unknown> = {}
): { subject: string; html: string } {
  const name = escapeHtml(recipientName || "there");
  const courseTitle = escapeHtml(data.courseTitle || "the course");
  const courseTitleText = plainText(data.courseTitle || "your new course");
  const instructorName = data.instructorName ? escapeHtml(data.instructorName) : "";

  switch (type) {
    case "verification_approved":
      return {
        subject: "🎉 Congratulations! You're now a Verified Expert on SkillSprint",
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 30px;">
              <h1 style="color: #22c55e; margin: 0;">⚡ SkillSprint</h1>
            </div>
            <h2 style="color: #333;">Congratulations, ${name}! 🎉</h2>
            <p style="color: #555; line-height: 1.6;">
              Great news! Your application to become a <strong>Verified Expert</strong> on SkillSprint has been approved.
            </p>
            <p style="color: #555; line-height: 1.6;">
              You now have access to exclusive features:
            </p>
            <ul style="color: #555; line-height: 1.8;">
              <li>✅ Verified badge on your profile</li>
              <li>✅ Priority placement in search results</li>
              <li>✅ Access to advanced analytics</li>
              <li>✅ Higher visibility to students</li>
            </ul>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${Deno.env.get("SITE_URL") || "https://skillsprint.app"}/dashboard/instructor" 
                 style="background: linear-gradient(135deg, #22c55e, #16a34a); color: white; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                Go to Dashboard
              </a>
            </div>
            <p style="color: #888; font-size: 12px; text-align: center;">
              © ${new Date().getFullYear()} SkillSprint. All rights reserved.
            </p>
          </div>
        `,
      };

    case "verification_rejected":
      return {
        subject: "Update on Your SkillSprint Verification Request",
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 30px;">
              <h1 style="color: #22c55e; margin: 0;">⚡ SkillSprint</h1>
            </div>
            <h2 style="color: #333;">Hi ${name},</h2>
            <p style="color: #555; line-height: 1.6;">
              Thank you for your interest in becoming a Verified Expert on SkillSprint.
            </p>
            <p style="color: #555; line-height: 1.6;">
              After reviewing your application, we're unable to approve your verification request at this time. This doesn't affect your ability to create and publish courses on our platform.
            </p>
            <p style="color: #555; line-height: 1.6;">
              You're welcome to reapply after updating your profile and documentation. If you have questions, please don't hesitate to reach out.
            </p>
            <p style="color: #555; line-height: 1.6;">
              Keep creating great content!
            </p>
            <p style="color: #888; font-size: 12px; text-align: center; margin-top: 30px;">
              © ${new Date().getFullYear()} SkillSprint. All rights reserved.
            </p>
          </div>
        `,
      };

    case "course_enrollment":
      return {
        subject: `🎓 Welcome to "${courseTitleText}"!`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 30px;">
              <h1 style="color: #22c55e; margin: 0;">⚡ SkillSprint</h1>
            </div>
            <h2 style="color: #333;">Welcome aboard, ${name}! 🚀</h2>
            <p style="color: #555; line-height: 1.6;">
              You've successfully enrolled in <strong>"${courseTitle}"</strong>${instructorName ? ` by ${instructorName}` : ""}.
            </p>
            <p style="color: #555; line-height: 1.6;">
              Here's what you can expect:
            </p>
            <ul style="color: #555; line-height: 1.8;">
              <li>📚 Structured learning modules</li>
              <li>🎯 Interactive quizzes to test your knowledge</li>
              <li>📜 Certificate upon completion</li>
            </ul>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${Deno.env.get("SITE_URL") || "https://skillsprint.app"}/course/${encodeURIComponent(String(data.courseId ?? ""))}" 
                 style="background: linear-gradient(135deg, #22c55e, #16a34a); color: white; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                Start Learning
              </a>
            </div>
            <p style="color: #888; font-size: 12px; text-align: center;">
              © ${new Date().getFullYear()} SkillSprint. All rights reserved.
            </p>
          </div>
        `,
      };

    case "withdrawal_approved":
      return {
        subject: "💰 Your Withdrawal Request Has Been Approved",
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 30px;">
              <h1 style="color: #22c55e; margin: 0;">⚡ SkillSprint</h1>
            </div>
            <h2 style="color: #333;">Good news, ${name}! 💰</h2>
            <p style="color: #555; line-height: 1.6;">
              Your withdrawal request has been approved.
            </p>
            <div style="background: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; padding: 20px; margin: 20px 0; text-align: center;">
              <p style="color: #166534; margin: 0; font-size: 24px; font-weight: bold;">
                $${Number(data.amount || 0).toFixed(2)}
              </p>
              <p style="color: #15803d; margin: 5px 0 0; font-size: 14px;">Amount Approved</p>
            </div>
            <p style="color: #555; line-height: 1.6;">
              Payouts are handled separately from this approval, so please
              watch for a follow-up about how and when the payment will be
              sent. This email confirms the approval status only.
            </p>
            <p style="color: #555; line-height: 1.6;">
              Thank you for being a valued instructor on SkillSprint!
            </p>
            <p style="color: #888; font-size: 12px; text-align: center; margin-top: 30px;">
              © ${new Date().getFullYear()} SkillSprint. All rights reserved.
            </p>
          </div>
        `,
      };

    case "withdrawal_rejected":
      return {
        subject: "Update on Your Withdrawal Request",
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 30px;">
              <h1 style="color: #22c55e; margin: 0;">⚡ SkillSprint</h1>
            </div>
            <h2 style="color: #333;">Hi ${name},</h2>
            <p style="color: #555; line-height: 1.6;">
              We were unable to process your withdrawal request for <strong>$${Number(data.amount || 0).toFixed(2)}</strong> at this time.
            </p>
            <p style="color: #555; line-height: 1.6;">
              This may be due to incomplete payment information or other verification requirements. Please review your payout settings and try again.
            </p>
            <p style="color: #555; line-height: 1.6;">
              If you believe this is an error, please contact our support team for assistance.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${Deno.env.get("SITE_URL") || "https://skillsprint.app"}/dashboard/instructor" 
                 style="background: linear-gradient(135deg, #22c55e, #16a34a); color: white; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                Go to Dashboard
              </a>
            </div>
            <p style="color: #888; font-size: 12px; text-align: center;">
              © ${new Date().getFullYear()} SkillSprint. All rights reserved.
            </p>
          </div>
        `,
      };

    default:
      return {
        subject: "Notification from SkillSprint",
        html: `<p>You have a new notification from SkillSprint.</p>`,
      };
  }
}

const handler = async (req: Request): Promise<Response> => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
      return jsonResponse({ success: false, error: "Email service is not configured" }, 500);
    }

    // Require a valid signed-in user. Without this, anyone who knows the
    // function URL could send SkillSprint-branded email to arbitrary
    // recipients through our Resend account.
    const authHeader = req.headers.get("Authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : null;
    if (!token) {
      return jsonResponse({ success: false, error: "Unauthorized" }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return jsonResponse({ success: false, error: "Unauthorized" }, 401);
    }

    let payload: NotificationRequest;
    try {
      payload = (await req.json()) as NotificationRequest;
    } catch {
      return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
    }

    const { type, recipientEmail, recipientName, data } = payload ?? {};

    if (!type || !ALLOWED_TYPES.includes(type)) {
      return jsonResponse({ success: false, error: "Invalid notification type" }, 400);
    }
    if (!recipientEmail || !EMAIL_PATTERN.test(recipientEmail)) {
      return jsonResponse({ success: false, error: "Invalid recipient email" }, 400);
    }
    if (data !== undefined && (typeof data !== "object" || data === null || Array.isArray(data))) {
      return jsonResponse({ success: false, error: "Invalid data payload" }, 400);
    }

    if (!Deno.env.get("RESEND_API_KEY")) {
      console.error("Missing RESEND_API_KEY");
      return jsonResponse({ success: false, error: "Email service is not configured" }, 500);
    }

    const { subject, html } = getEmailContent(type, recipientName || "", data || {});

    const { data: emailData, error: emailError } = await resend.emails.send({
      from: Deno.env.get("EMAIL_FROM") || "SkillSprint <noreply@resend.dev>",
      to: [recipientEmail],
      subject,
      html,
    });

    if (emailError) {
      console.error("Resend rejected the email:", emailError);
      return jsonResponse(
        { success: false, error: emailError.message || "Email provider rejected the request" },
        502
      );
    }

    console.log(`Sent ${type} notification to ${recipientEmail}`);
    return jsonResponse({ success: true, data: emailData }, 200);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    console.error("Error sending notification email:", errorMessage);
    return jsonResponse({ success: false, error: errorMessage }, 500);
  }
};

serve(handler);
