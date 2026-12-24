import { useState, useRef } from "react";
import { motion } from "framer-motion";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import {
  Upload,
  File,
  CheckCircle,
  Clock,
  XCircle,
  Loader2,
  FileText,
  Download,
  AlertTriangle,
  RotateCcw
} from "lucide-react";
import { toast } from "sonner";

interface PracticalUploadProps {
  courseId: string;
}

const ACCEPTED_EXTENSIONS = [".zip", ".rar", ".pdf", ".doc", ".docx"];
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(",");
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB

function getExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf(".");
  return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : "";
}

/** Returns an error message if the file is not acceptable, otherwise null. */
function validateFile(file: File): string | null {
  if (!ACCEPTED_EXTENSIONS.includes(getExtension(file.name))) {
    return `Only ${ACCEPTED_EXTENSIONS.join(", ")} files are accepted.`;
  }
  if (file.size === 0) {
    return "That file is empty. Please choose a different file.";
  }
  if (file.size > MAX_FILE_SIZE) {
    return "File size must be less than 50MB.";
  }
  return null;
}

export default function PracticalUpload({ courseId }: PracticalUploadProps) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Fetch existing submission
  const {
    data: submission,
    isError: submissionError,
    error: submissionFetchError,
    refetch: refetchSubmission
  } = useQuery({
    queryKey: ["practical-submission", courseId, profile?.id],
    queryFn: async () => {
      if (!profile?.id) return null;

      const { data, error } = await supabase
        .from("practical_submissions")
        .select("*")
        .eq("course_id", courseId)
        .eq("student_id", profile.id)
        .maybeSingle();

      if (error) throw error;
      return data;
    },
    enabled: !!profile?.id
  });

  // Upload mutation (also handles resubmission after a fail via upsert)
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!profile?.id || !profile.user_id) {
        throw new Error("You need to be signed in to submit your project.");
      }
      const validationError = validateFile(file);
      if (validationError) throw new Error(validationError);

      // Storage policies key off the auth user id, so the first folder
      // must be profile.user_id (auth uid), not profile.id.
      const fileExt = getExtension(file.name).slice(1);
      const fileName = `${profile.user_id}/${courseId}/${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("practical-submissions")
        .upload(fileName, file);

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("practical-submissions")
        .getPublicUrl(fileName);

      // Upsert so a resubmission replaces the failed attempt and clears
      // the previous review state.
      const { error: upsertError } = await supabase
        .from("practical_submissions")
        .upsert(
          {
            course_id: courseId,
            student_id: profile.id,
            file_url: urlData.publicUrl,
            file_name: file.name,
            status: "pending",
            feedback: null,
            reviewed_at: null,
            submitted_at: new Date().toISOString()
          },
          {
            onConflict: "student_id,course_id"
          }
        );

      if (upsertError) throw upsertError;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["practical-submission"] });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.success("Project submitted successfully!");
    },
    onError: (error) => {
      const message =
        error instanceof Error ? error.message : "Please try again.";
      toast.error(`Failed to submit project: ${message}`);
      console.error(error);
    }
  });

  const uploading = uploadMutation.isPending;

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validationError = validateFile(file);
    if (validationError) {
      toast.error(validationError);
      // Clear the input so the same file can be re-selected after fixing it.
      e.target.value = "";
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmit = () => {
    if (selectedFile && !uploading) {
      uploadMutation.mutate(selectedFile);
    }
  };

  const getStatusBadge = () => {
    if (!submission) return null;

    switch (submission.status) {
      case "pending":
        return (
          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-warning/10 text-warning">
            <Clock className="w-4 h-4" />
            <span className="text-sm font-medium">Pending Review</span>
          </div>
        );
      case "pass":
        return (
          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-success/10 text-success">
            <CheckCircle className="w-4 h-4" />
            <span className="text-sm font-medium">Passed</span>
          </div>
        );
      case "fail":
        return (
          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-destructive/10 text-destructive">
            <XCircle className="w-4 h-4" />
            <span className="text-sm font-medium">Needs Revision</span>
          </div>
        );
      default:
        return null;
    }
  };

  const renderSelectedFile = (submitLabel: string) =>
    selectedFile && (
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-muted rounded-lg">
        <div className="flex items-center gap-3 min-w-0">
          <File className="w-8 h-8 text-sprint flex-shrink-0" />
          <div className="min-w-0">
            <p className="font-medium text-card-foreground truncate">
              {selectedFile.name}
            </p>
            <p className="text-xs text-muted-foreground">
              {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
            </p>
          </div>
        </div>
        <Button variant="sprint" onClick={handleSubmit} disabled={uploading}>
          {uploading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Uploading...
            </>
          ) : (
            <>
              <Upload className="w-4 h-4 mr-2" />
              {submitLabel}
            </>
          )}
        </Button>
      </div>
    );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-8 p-6 bg-card border border-border rounded-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-sprint/10 flex items-center justify-center">
            <FileText className="w-5 h-5 text-sprint" />
          </div>
          <div>
            <h3 className="font-semibold text-card-foreground">Practical Project</h3>
            <p className="text-sm text-muted-foreground">
              Submit your final project for review
            </p>
          </div>
        </div>
        {getStatusBadge()}
      </div>

      {submissionError ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-3 p-4 rounded-lg bg-destructive/10 text-destructive"
          >
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <p className="text-sm">
              Couldn't check for an existing submission
              {submissionFetchError instanceof Error
                ? `: ${submissionFetchError.message}`
                : "."}{" "}
              Please retry before uploading so you don't overwrite a previous
              submission by mistake.
            </p>
          </div>
          <Button variant="outline" onClick={() => refetchSubmission()}>
            <RotateCcw className="w-4 h-4 mr-2" />
            Try again
          </Button>
        </div>
      ) : submission ? (
        <div className="space-y-4">
          {/* Existing submission */}
          <div className="p-4 bg-muted rounded-lg flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <File className="w-8 h-8 text-muted-foreground flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-medium text-card-foreground truncate">
                  {submission.file_name ?? "Submitted file"}
                </p>
                {submission.submitted_at && (
                  <p className="text-xs text-muted-foreground">
                    Submitted{" "}
                    {new Date(submission.submitted_at).toLocaleDateString()}
                  </p>
                )}
              </div>
            </div>
            <a
              href={submission.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sprint hover:underline flex items-center gap-1"
            >
              <Download className="w-4 h-4" />
              Download
            </a>
          </div>

          {/* Feedback */}
          {submission.feedback && (
            <div
              className={`p-4 rounded-lg ${
                submission.status === "pass" ? "bg-success/10" : "bg-destructive/10"
              }`}
            >
              <p className="text-sm font-medium mb-1">Instructor Feedback:</p>
              <p className="text-sm text-muted-foreground">{submission.feedback}</p>
            </div>
          )}

          {submission.status === "pending" && (
            <p className="text-sm text-muted-foreground">
              Your project is waiting for instructor review. Your certificate
              will be available once it passes.
            </p>
          )}

          {/* Resubmit option if failed */}
          {submission.status === "fail" && (
            <div className="pt-4 border-t border-border space-y-4">
              <p className="text-sm text-muted-foreground">
                Your submission needs revision. Please upload an updated
                version (ZIP, RAR, PDF, DOC or DOCX up to 50MB).
              </p>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleFileSelect}
                accept={ACCEPT_ATTR}
              />
              <Button
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <Upload className="w-4 h-4 mr-2" />
                {selectedFile ? "Choose a Different File" : "Upload New Version"}
              </Button>

              {/* Selected file preview + submit for the resubmission */}
              {renderSelectedFile("Resubmit Project")}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Upload area */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-border rounded-xl p-8 text-center cursor-pointer hover:border-sprint/50 transition-colors"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={handleFileSelect}
              accept={ACCEPT_ATTR}
            />
            <Upload className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-card-foreground font-medium">
              Click to upload your project
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              ZIP, RAR, PDF, DOC, DOCX up to 50MB
            </p>
          </div>

          {/* Selected file preview */}
          {renderSelectedFile("Submit Project")}
        </div>
      )}
    </motion.div>
  );
}
