import { Navigate, Outlet, useLocation } from "react-router";
import type { UserRole } from "../../../shared/types";
import { useAuth } from "../../lib/auth";
import { Spinner } from "../ui/Spinner";

const RANK: Record<UserRole, number> = { reader: 1, editor: 2, admin: 3 };

/**
 * Garde de navigation côté client. La vraie protection est côté serveur (requireAuth sur
 * chaque route API) : cette garde sert uniquement l'expérience utilisateur.
 */
export function ProtectedRoute({ minRole = "reader" }: { minRole?: UserRole }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (!user) {
    const next = location.pathname + location.search;
    return <Navigate to={`/connexion${next !== "/" ? `?suite=${encodeURIComponent(next)}` : ""}`} replace />;
  }
  if (RANK[user.role] < RANK[minRole]) return <Navigate to="/" replace />;
  return <Outlet />;
}
