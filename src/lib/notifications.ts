import { supabase } from "@/integrations/supabase/client";

export type NotificationType =
  | "verification_approved"
  | "verification_rejected"
  | "course_enrollment"
  | "withdrawal_approved"
  | "withdrawal_rejected";

interface SendNotificationParams {
  type: NotificationType;
  recipientEmail: string;
  recipientName?: string;
  data?: Record<string, unknown>;
}

export interface SendNotificationResult {
  success: boolean;
  error?: string;
}

/**
 * Send a notification email via the send-notification-email edge function.
 * Never throws: failures are returned as `{ success: false, error }` so
 * callers can fire-and-forget without risking an unhandled rejection
 * breaking the action that triggered the email.
 */
export async function sendNotificationEmail({
  type,
  recipientEmail,
  recipientName,
  data,
}: SendNotificationParams): Promise<SendNotificationResult> {
  if (!type || !recipientEmail) {
    return { success: false, error: "Missing notification type or recipient email" };
  }

  try {
    const { data: response, error } = await supabase.functions.invoke(
      "send-notification-email",
      {
        body: { type, recipientEmail, recipientName, data },
      }
    );

    if (error) {
      console.error("Failed to send notification email:", error);
      return { success: false, error: error.message };
    }

    if (response && response.success === false) {
      const message =
        typeof response.error === "string" ? response.error : "Email service rejected the request";
      console.error("Failed to send notification email:", message);
      return { success: false, error: message };
    }

    return { success: true };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Unknown error";
    console.error("Error invoking email function:", errorMessage);
    return { success: false, error: errorMessage };
  }
}

// Helper functions for common notification types
export const notifyVerificationApproved = (email: string, name?: string) =>
  sendNotificationEmail({
    type: "verification_approved",
    recipientEmail: email,
    recipientName: name,
  });

export const notifyVerificationRejected = (email: string, name?: string) =>
  sendNotificationEmail({
    type: "verification_rejected",
    recipientEmail: email,
    recipientName: name,
  });

export const notifyCourseEnrollment = (
  email: string,
  name: string | undefined,
  courseId: string,
  courseTitle: string,
  instructorName?: string
) =>
  sendNotificationEmail({
    type: "course_enrollment",
    recipientEmail: email,
    recipientName: name,
    data: { courseId, courseTitle, instructorName },
  });

export const notifyWithdrawalApproved = (
  email: string,
  name: string | undefined,
  amount: number
) =>
  sendNotificationEmail({
    type: "withdrawal_approved",
    recipientEmail: email,
    recipientName: name,
    data: { amount },
  });

export const notifyWithdrawalRejected = (
  email: string,
  name: string | undefined,
  amount: number
) =>
  sendNotificationEmail({
    type: "withdrawal_rejected",
    recipientEmail: email,
    recipientName: name,
    data: { amount },
  });
