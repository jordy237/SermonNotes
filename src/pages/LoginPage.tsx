import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { AuthLayout } from "../components/layout/AuthLayout";
import { Button } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { t } from "../i18n";

/** N'autorise que les redirections internes (pas d'URL externe via ?suite=). */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const next = safeNext(params.get("suite"));

  if (user) return <Navigate to={next} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : t().login.networkError);
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
          <h1 className="font-serif text-[30px] font-medium tracking-[-0.01em] text-night-900">{t().login.title}</h1>
          <p className="mt-2 text-slate">{t().login.intro}</p>

          <form onSubmit={onSubmit} className="mt-9 flex flex-col gap-5" noValidate>
            <Field
              label={t().login.email}
              type="email"
              name="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
            <Field
              label={t().login.password}
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && (
              <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={submitting || !email || !password} className="mt-2 w-full">
              {submitting ? t().login.submitting : t().login.submit}
            </Button>
          </form>
          <p className="mt-8 text-sm text-slate">
            Pas encore de compte ?{" "}
            <Link to="/inscription" className="font-medium text-night-800 underline underline-offset-4 hover:text-night-900">
              Demander un accès
            </Link>
          </p>
    </AuthLayout>
  );
}
