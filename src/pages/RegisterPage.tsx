import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router";
import { CheckCircle2 } from "lucide-react";
import { PASSWORD_MIN, registerSchema } from "../../shared/auth";
import { AuthLayout } from "../components/layout/AuthLayout";
import { Button, ButtonLink } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { TextAreaField } from "../components/ui/FormControls";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";

type FieldName = "displayName" | "email" | "password" | "confirm" | "message";

export function RegisterPage() {
  const { user } = useAuth();
  const [values, setValues] = useState({ displayName: "", email: "", password: "", confirm: "", message: "", website: "" });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  if (user) return <Navigate to="/" replace />;

  const set = (k: keyof typeof values) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (k in errors) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    const parsed = registerSchema.safeParse(values);
    const errs: Partial<Record<FieldName, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as FieldName;
        if (!errs[k]) errs[k] = issue.message;
      }
    }
    if (values.password && values.confirm !== values.password) errs.confirm = "Les deux mots de passe ne correspondent pas.";
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      document.getElementById(`r-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const { confirm: _confirm, ...payload } = values;
      const r = await api<{ message: string }>("/auth/register", { method: "POST", json: payload });
      setSentMessage(r.message);
    } catch (err) {
      setSubmitError(err instanceof ApiRequestError ? err.message : "Le serveur ne répond pas. Réessayez.");
    } finally {
      setSubmitting(false);
    }
  }

  if (sentMessage) {
    return (
      <AuthLayout>
        <CheckCircle2 className="text-success" size={30} strokeWidth={1.5} aria-hidden="true" />
        <h1 className="mt-4 font-serif text-[30px] font-medium tracking-[-0.01em] text-night-900">Demande envoyée</h1>
        <p className="mt-3 leading-relaxed text-slate">{sentMessage}</p>
        <p className="mt-3 leading-relaxed text-slate">
          Une fois votre compte validé, connectez-vous avec l'adresse e-mail et le mot de passe que vous venez de choisir.
        </p>
        <ButtonLink to="/connexion" variant="secondary" className="mt-8">
          Retour à la connexion
        </ButtonLink>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1 className="font-serif text-[30px] font-medium tracking-[-0.01em] text-night-900">Demander un accès</h1>
      <p className="mt-2 leading-relaxed text-slate">
        Créez votre compte. Un administrateur le validera avant votre première connexion.
      </p>

      <form onSubmit={(e) => void onSubmit(e)} className="mt-9 flex flex-col gap-5" noValidate>
        <Field id="r-displayName" label="Nom" autoComplete="name" value={values.displayName} onChange={set("displayName")} error={errors.displayName} maxLength={80} />
        <Field id="r-email" label="Adresse e-mail" type="email" autoComplete="email" value={values.email} onChange={set("email")} error={errors.email} />
        <Field
          id="r-password"
          label="Mot de passe"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={set("password")}
          error={errors.password}
          hint={`${PASSWORD_MIN} caractères minimum. Une phrase de quelques mots est facile à retenir et solide.`}
        />
        <Field id="r-confirm" label="Confirmer le mot de passe" type="password" autoComplete="new-password" value={values.confirm} onChange={set("confirm")} error={errors.confirm} />
        <TextAreaField
          id="r-message"
          label="Message à l'administrateur"
          rows={3}
          value={values.message}
          onChange={set("message")}
          error={errors.message}
          maxLength={500}
          hint="Facultatif : votre église ou votre rôle, pour qu'on vous reconnaisse."
        />
        {/* Piège à robots : invisible pour les personnes, ignoré par les lecteurs d'écran. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Site web
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={set("website")} />
          </label>
        </div>
        {submitError && (
          <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {submitError}
          </p>
        )}
        <Button type="submit" size="lg" disabled={submitting} className="mt-2 w-full">
          {submitting ? "Envoi…" : "Envoyer la demande"}
        </Button>
      </form>
      <p className="mt-8 text-sm text-slate">
        Déjà un compte ?{" "}
        <Link to="/connexion" className="font-medium text-night-800 underline underline-offset-4 hover:text-night-900">
          Se connecter
        </Link>
      </p>
    </AuthLayout>
  );
}
