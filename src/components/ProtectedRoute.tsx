import { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Loader2 } from "lucide-react";

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: ("student" | "instructor")[];
  requireAdmin?: boolean;
}

function LoadingScreen({ message = "Loading..." }: { message?: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-sprint" />
        <p className="text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

export default function ProtectedRoute({
  children,
  allowedRoles,
  requireAdmin = false,
}: ProtectedRouteProps) {
  const { user, profile, loading, profileLoading, isAdmin } = useAuth();

  // Wait for the session, profile, and admin check to settle before making
  // any routing decision — otherwise admins get bounced and role checks run
  // against a null profile.
  // (A background refreshProfile() with a profile already in hand does not
  // block rendering, so e.g. saving Settings doesn't unmount the page.)
  if (loading || (profileLoading && !profile)) {
    return <LoadingScreen />;
  }

  // Not logged in
  if (!user) {
    return <Navigate to="/auth?mode=login" replace />;
  }

  // Signed in but the profile has not loaded (or does not exist yet, e.g.
  // the signup trigger has not created it). Never render children against a
  // null profile; verified admins are the one exception, since the admin
  // panel does not depend on a student/instructor profile.
  if (!profile && !isAdmin) {
    return <LoadingScreen message="Loading your profile..." />;
  }

  // Require admin role (only evaluated after loading has finished above)
  if (requireAdmin && !isAdmin) {
    return <Navigate to="/dashboard/student" replace />;
  }

  // Check role access. Admins may view either dashboard.
  if (allowedRoles && profile && !isAdmin && !allowedRoles.includes(profile.role)) {
    const redirectPath =
      profile.role === "instructor" ? "/dashboard/instructor" : "/dashboard/student";
    return <Navigate to={redirectPath} replace />;
  }

  return <>{children}</>;
}
