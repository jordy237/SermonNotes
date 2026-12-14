import { Link } from "react-router";
import { useAuth } from "../lib/auth";
import { t } from "../i18n";

function PageHeader({ title, intro }: { title: string; intro?: string }) {
  return (
    <header className="mb-10">
      <h1 className="font-serif text-[32px] font-medium tracking-[-0.015em] text-night-900">{title}</h1>
      {intro && <p className="mt-2 max-w-2xl text-slate">{intro}</p>}
    </header>
  );
}

function Upcoming({ text }: { text: string }) {
  return (
    <div className="max-w-2xl rounded-[var(--radius-card)] border border-dashed border-slate-light/60 px-6 py-8 text-slate">
      {text}
    </div>
  );
}

export function LibraryPage() {
  return (
    <>
      <PageHeader title={t().nav.library} />
      <Upcoming text={t().comingSoon.library} />
    </>
  );
}

export function NewSermonPage() {
  return (
    <>
      <PageHeader title={t().nav.newSermon} />
      <Upcoming text={t().comingSoon.newSermon} />
    </>
  );
}

const LIMITS: Array<[string, string, string]> = [
  ["Workers AI", "10 000 neurones par jour", "Whisper turbo ≈ 46,6 neurones par minute d'audio : environ 3 h 30 d'audio par jour."],
  ["Workers (offre gratuite)", "10 ms de CPU par requête", "Suffisant pour l'interface et l'API ; le passage à l'offre payante est conseillé pour les traitements lourds."],
  ["Corps de requête", "100 Mo maximum", "Les fichiers sont envoyés en morceaux de 10 Mo (upload multipart R2)."],
  ["D1", "5 M lignes lues, 100 000 écrites par jour, 500 Mo par base", "Requêtes indexées et regroupées pour rester très en dessous."],
  ["R2", "10 Go stockés, 1 M d'écritures par mois", "Audio compressé conservé ; vidéo originale facultative."],
  ["Queues", "10 000 opérations par jour", "Un message par segment de transcription."],
];

export function SettingsPage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title={t().nav.settings} />
      <section className="max-w-3xl">
        <h2 className="font-serif text-xl font-medium">{t().settings.account}</h2>
        <dl className="mt-4 grid grid-cols-[140px_1fr] gap-y-2 text-sm">
          <dt className="text-slate">E-mail</dt>
          <dd>{user?.email}</dd>
          <dt className="text-slate">{t().settings.role}</dt>
          <dd>{user ? t().settings.roles[user.role] : ""}</dd>
        </dl>

        <h2 className="mt-12 font-serif text-xl font-medium">{t().settings.limitsTitle}</h2>
        <div className="mt-4 overflow-x-auto rounded-[var(--radius-card)] border border-mist bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-paper text-[13px] text-slate">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Service</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Limite gratuite</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Dans SermonNotes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-mist">
              {LIMITS.map(([service, limit, note]) => (
                <tr key={service} className="align-top">
                  <th scope="row" className="px-4 py-3 font-medium text-night-900">{service}</th>
                  <td className="px-4 py-3 tabular-nums">{limit}</td>
                  <td className="px-4 py-3 text-slate">{note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export function NotFoundPage() {
  return (
    <>
      <PageHeader title={t().notFound.title} />
      <Link to="/" className="font-medium text-night-700 underline underline-offset-4">
        {t().notFound.back}
      </Link>
    </>
  );
}
