import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { BookMark, Logo } from "../components/brand/Logo";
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
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Panneau bleu nuit : l'identité, une seule fois, en grand */}
      <section className="relative hidden overflow-hidden bg-night-900 lg:flex lg:flex-col lg:justify-between lg:p-14">
        <Logo tone="light" size="md" />
        <div className="relative z-10 max-w-md">
          <p className="font-serif text-[40px] font-light leading-[1.15] tracking-[-0.015em] text-paper">
            De l'enregistrement
            <br />
            au livret d'étude.
          </p>
          <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-paper/60">
            Transcription fidèle, chapitres, références bibliques et PDF prêt à partager, à partir de vos
            enregistrements Zoom.
          </p>
        </div>
        <div className="pointer-events-none absolute -bottom-24 -right-28 opacity-[0.07]" aria-hidden="true">
          <BookMark size={520} tone="light" />
        </div>
        <p className="relative z-10 text-xs text-paper/40">Espace privé</p>
      </section>

      {/* Formulaire */}
      <section className="flex items-center justify-center px-6 py-14">
        <div className="w-full max-w-[380px]">
          <div className="mb-10 lg:hidden">
            <Logo tone="dark" size="md" />
          </div>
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
        </div>
      </section>
    </div>
  );
}
