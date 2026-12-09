import { useI18n } from "@/features/language/language";
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "@/features/auth/store";
import { isDemo } from "@/lib/demo";

function Splash() {
  const { t } = useI18n();
  return (
    <div className="grid min-h-svh place-items-center text-sm text-muted-foreground">{t("Loading…")}</div>
  );
}

export function RequireAuth() {
  const status = useAuth((s) => s.status);
  if (isDemo) return <Outlet />;
  if (status === "loading") return <Splash />;
  return status === "authenticated" ? (
    <Outlet />
  ) : (
    <Navigate to="/login" replace />
  );
}

export function GuestOnly() {
  const status = useAuth((s) => s.status);
  if (isDemo) return <Navigate to="/" replace />;
  if (status === "loading") return <Splash />;
  return status === "authenticated" ? <Navigate to="/" replace /> : <Outlet />;
}
