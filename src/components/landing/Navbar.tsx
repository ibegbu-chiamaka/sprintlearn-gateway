import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Menu, X, Zap } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export function Navbar() {
  const { user, profile, signOut, isAdmin } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const getDashboardLink = () => {
    if (isAdmin) return "/admin";
    if (profile?.role === "instructor") return "/dashboard/instructor";
    return "/dashboard/student";
  };

  const closeMobile = () => setMobileOpen(false);
  const mobileLinkClass = "block px-2 py-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors";

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-background/80 backdrop-blur-lg border-b border-border">
      <div className="container px-4">
        <div className="flex items-center justify-between h-16">
          <Link to="/" className="flex items-center gap-2" onClick={closeMobile}>
            <div className="w-8 h-8 rounded-lg bg-gradient-sprint flex items-center justify-center">
              <Zap className="w-5 h-5 text-sprint-foreground" />
            </div>
            <span className="text-xl font-bold text-foreground">
              Skill<span className="text-sprint">Sprint</span>
            </span>
          </Link>

          <div className="hidden md:flex items-center gap-8">
            <Link to="/courses" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
              Browse Courses
            </Link>
            {user && (
              <Link to="/settings" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                Settings
              </Link>
            )}
            {isAdmin && (
              <Link to="/admin" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                Admin
              </Link>
            )}
          </div>

          <div className="hidden md:flex items-center gap-3">
            {user ? (
              <>
                <Link to={getDashboardLink()}>
                  <Button variant="ghost" size="sm">Dashboard</Button>
                </Link>
                <Button variant="outline" size="sm" onClick={() => signOut()}>Sign Out</Button>
              </>
            ) : (
              <>
                <Link to="/auth?mode=login"><Button variant="ghost" size="sm">Log In</Button></Link>
                <Link to="/auth?mode=signup"><Button variant="sprint" size="sm">Sign Up</Button></Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-foreground hover:bg-muted transition-colors"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-border bg-background px-4 py-3 space-y-1">
          <Link to="/courses" className={mobileLinkClass} onClick={closeMobile}>Browse Courses</Link>
          {user ? (
            <>
              <Link to={getDashboardLink()} className={mobileLinkClass} onClick={closeMobile}>Dashboard</Link>
              <Link to="/settings" className={mobileLinkClass} onClick={closeMobile}>Settings</Link>
              {isAdmin && <Link to="/admin" className={mobileLinkClass} onClick={closeMobile}>Admin</Link>}
              <button
                type="button"
                className={`${mobileLinkClass} w-full text-left`}
                onClick={() => { closeMobile(); void signOut(); }}
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link to="/auth?mode=login" className={mobileLinkClass} onClick={closeMobile}>Log In</Link>
              <Link to="/auth?mode=signup" className={mobileLinkClass} onClick={closeMobile}>Sign Up</Link>
            </>
          )}
        </div>
      )}
    </nav>
  );
}
