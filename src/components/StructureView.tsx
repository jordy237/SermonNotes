import type { ReactNode } from "react";
import type { BibleRefDto, ChapterDto, SermonStructure } from "../../shared/types";
import { formatTimestamp } from "../lib/format";

// Quatre provenances, toujours distinguées visuellement (exigence de fidélité) :
//   paroles du prédicateur · citations bibliques · résumés de l'IA · suggestions de l'IA.

function AiLabel({ kind = "summary" }: { kind?: "summary" | "suggestion" }) {
  return (
    <span className="ml-2 rounded-full bg-paper-dim px-2 py-0.5 align-middle text-[11px] font-medium text-slate">
      {kind === "summary" ? "Rédigé par l'IA" : "Suggestion de l'IA"}
    </span>
  );
}

function Heading({ children, ai }: { children: ReactNode; ai?: "summary" | "suggestion" }) {
  return (
    <h4 className="mt-6 text-[13px] font-semibold text-night-800">
      {children}
      {ai && <AiLabel kind={ai} />}
    </h4>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="mt-2 flex flex-col gap-1.5 text-[15px] leading-relaxed text-night-900">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2.5">
          <span aria-hidden="true" className="mt-[0.7em] h-1 w-1 shrink-0 rounded-full bg-gold" />
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}

/** Texte de développement : « ### » = sous-partie, « - » = élément de liste. */
function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-night-900">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        const heading = lines[0]?.startsWith("### ") ? lines.shift()!.slice(4) : null;
        const bullets = lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
        const para = lines.filter((l) => !l.startsWith("- ")).join(" ");
        return (
          <div key={i}>
            {heading && <h5 className="font-serif text-[16px] font-medium text-night-900">{heading}</h5>}
            {para && <p className={heading ? "mt-1" : ""}>{para}</p>}
            {bullets.length > 0 && <List items={bullets} />}
          </div>
        );
      })}
    </div>
  );
}

const REF_TYPE: Record<BibleRefDto["type"], string> = {
  explicit_quote: "Passage lu ou cité",
  reference: "Référence mentionnée",
  allusion: "Allusion",
};

function BibleRefs({ refs }: { refs: BibleRefDto[] }) {
  return (
    <ul className="mt-2 flex flex-col gap-2">
      {refs.map((r) => (
        <li key={r.id} className="rounded-[var(--radius-control)] border border-mist bg-paper/60 px-3.5 py-2.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-serif text-[16px] font-medium text-night-900">{r.reference}</span>
            <span className="text-xs text-slate">{REF_TYPE[r.type]}</span>
            {r.timestamp != null && <span className="text-xs tabular-nums text-slate-light">{formatTimestamp(r.timestamp)}</span>}
            <span className="text-xs text-slate-light">
              {r.source === "detected" ? "repérée dans la transcription" : r.source === "ai" ? "proposée par l'IA, à vérifier" : "ajoutée à la main"}
            </span>
          </div>
          {r.quotation && (
            <p className="mt-1.5 font-serif text-[14px] leading-relaxed text-night-800">
              Tel que prononcé : « {r.quotation} »
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Chapter({ ch, open }: { ch: ChapterDto; open: boolean }) {
  return (
    <details open={open} className="group border-t border-mist py-5 first:border-t-0">
      <summary className="flex cursor-pointer list-none items-baseline gap-4 [&::-webkit-details-marker]:hidden">
        <span className="w-8 shrink-0 font-serif text-[28px] font-light leading-none text-gold">{ch.number}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-serif text-[20px] font-medium leading-snug text-night-900">{ch.title}</span>
          {ch.subtitle && <span className="mt-0.5 block text-[14px] text-slate">{ch.subtitle}</span>}
        </span>
        {ch.start != null && (
          <span className="shrink-0 text-[13px] tabular-nums text-slate">
            {formatTimestamp(ch.start)}
            {ch.end != null ? ` – ${formatTimestamp(ch.end)}` : ""}
          </span>
        )}
      </summary>

      <div className="mt-4 pl-12">
        <Heading ai="summary">Résumé</Heading>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-night-900">{ch.summary}</p>

        {ch.content && (
          <>
            <Heading ai="summary">Développement</Heading>
            <div className="mt-2 max-w-[70ch]">
              <RichText text={ch.content} />
            </div>
          </>
        )}

        {ch.pastorQuotes.length > 0 && (
          <>
            <Heading>Paroles du prédicateur</Heading>
            <div className="mt-2 flex max-w-[70ch] flex-col gap-3">
              {ch.pastorQuotes.map((q, i) => (
                <blockquote key={i} className="border-l-2 border-gold pl-4">
                  <p className="font-serif text-[16px] leading-relaxed text-night-900">« {q.text} »</p>
                  <p className="mt-0.5 text-xs tabular-nums text-slate">{formatTimestamp(q.start)}</p>
                </blockquote>
              ))}
            </div>
          </>
        )}

        {ch.refs.length > 0 && (
          <>
            <Heading>Références bibliques</Heading>
            <div className="max-w-[70ch]">
              <BibleRefs refs={ch.refs} />
            </div>
          </>
        )}

        {ch.arguments.length > 0 && (
          <>
            <Heading ai="summary">Arguments présentés</Heading>
            <List items={ch.arguments} />
          </>
        )}
        {ch.keyPoints.length > 0 && (
          <>
            <Heading ai="summary">Points essentiels</Heading>
            <List items={ch.keyPoints} />
          </>
        )}
        {ch.applications.length > 0 && (
          <>
            <Heading ai="suggestion">Applications pratiques</Heading>
            <List items={ch.applications} />
          </>
        )}
      </div>
    </details>
  );
}

export function StructureView({ structure, currentTitle }: { structure: SermonStructure; currentTitle: string }) {
  const c = structure.conclusion;
  return (
    <div className="flex flex-col gap-12">
      {/* Légende des provenances */}
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3.5 w-0.5 bg-gold" /> Paroles du prédicateur, mot pour mot
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-sm border border-mist bg-paper" /> Références bibliques
        </span>
        <span className="flex items-center gap-2">
          <span className="rounded-full bg-paper-dim px-2 py-0.5 text-[11px] font-medium">Rédigé par l'IA</span> résumés
        </span>
        <span className="flex items-center gap-2">
          <span className="rounded-full bg-paper-dim px-2 py-0.5 text-[11px] font-medium">Suggestion de l'IA</span> pistes pédagogiques
        </span>
      </div>

      <section aria-labelledby="intro-title">
        <h3 id="intro-title" className="font-serif text-xl font-medium text-night-900">
          Introduction
          <AiLabel />
        </h3>
        {structure.suggestedTitle && structure.suggestedTitle !== currentTitle && (
          <p className="mt-2 text-sm text-slate">
            Titre proposé : <span className="font-serif text-night-900">{structure.suggestedTitle}</span>
          </p>
        )}
        <dl className="mt-4 grid max-w-[70ch] gap-x-6 gap-y-3 text-[15px] sm:grid-cols-[150px_1fr]">
          {structure.centralTheme && (
            <>
              <dt className="text-slate">Thème central</dt>
              <dd className="text-night-900">{structure.centralTheme}</dd>
            </>
          )}
          {structure.objective && (
            <>
              <dt className="text-slate">Objectif</dt>
              <dd className="text-night-900">{structure.objective}</dd>
            </>
          )}
        </dl>
        {structure.introduction && <p className="mt-4 max-w-[70ch] text-[15px] leading-relaxed text-night-900">{structure.introduction}</p>}
      </section>

      <section aria-labelledby="chapters-title">
        <h3 id="chapters-title" className="font-serif text-xl font-medium text-night-900">
          Chapitres
        </h3>
        <div className="mt-2">
          {structure.chapters.map((ch, i) => (
            <Chapter key={ch.id} ch={ch} open={i === 0} />
          ))}
        </div>
      </section>

      <section aria-labelledby="conclusion-title">
        <h3 id="conclusion-title" className="font-serif text-xl font-medium text-night-900">
          Conclusion
        </h3>
        {c.synthesis && (
          <>
            <Heading ai="summary">Synthèse</Heading>
            <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-night-900">{c.synthesis}</p>
          </>
        )}
        {c.exhortations.length > 0 && (
          <>
            <Heading ai="summary">Principales exhortations</Heading>
            <List items={c.exhortations} />
          </>
        )}
        {c.lessons.length > 0 && (
          <>
            <Heading ai="summary">Leçons à retenir</Heading>
            <List items={c.lessons} />
          </>
        )}
        {c.reflectionQuestions.length > 0 && (
          <>
            <Heading ai="suggestion">Questions de réflexion</Heading>
            <List items={c.reflectionQuestions} />
          </>
        )}
        {c.applications.length > 0 && (
          <>
            <Heading ai="suggestion">Applications pratiques</Heading>
            <List items={c.applications} />
          </>
        )}
      </section>
    </div>
  );
}
