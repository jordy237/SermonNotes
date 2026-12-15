import { formatSermonDate } from "../../lib/format";

/** Date de l'enseignement présentée comme une cote de bibliothèque. */
export function SermonDateBlock({ date }: { date: string }) {
  const full = formatSermonDate(date);
  const [y, m, d] = date.split("-").map(Number);
  const short = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString("fr-FR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <div className="text-center" title={full}>
      <p className="font-serif text-[26px] leading-none text-night-900">{d}</p>
      <p className="mt-1 whitespace-nowrap text-[11px] text-slate">{short}</p>
    </div>
  );
}
