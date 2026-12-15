// Aperçu du document final (même contenu que le PDF de la phase 6) : couverture, sommaire
// cliquable, introduction, chapitres avec encadrés, conclusion, annexe facultative.
import type { ReactNode } from "react";
import type { ContentBlock, DocChapter, DocumentModel } from "../../lib/document";
import { BookMark } from "../brand/Logo";

function Page({ children, className = "", dark = false }: { children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <div
      className={`mx-auto w-full max-w-[794px] shadow-[0_1px_3px_rgba(17,29,54,0.08),0_8px_24px_-12px_rgba(17,29,54,0.18)] ${dark ? "bg-night-900" : "bg-white"} ${className}`}
    >
      {children}
    </div>
  );
}

function Cover({ cover }: { cover: DocumentModel["cover"] }) {
  return (
    <Page dark className="relative flex aspect-[1/1.414] flex-col overflow-hidden px-[9%] py-[11%] text-paper">
      <div className="absolute inset-x-[9%] top-[7%] h-px bg-gold-light/40" aria-hidden="true" />
      <div className="absolute inset-x-[9%] bottom-[7%] h-px bg-gold-light/40" aria-hidden="true" />
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <BookMark size={64} tone="light" />
        {cover.context && <p className="mt-10 text-[13px] tracking-[0.04em] text-gold-light">{cover.context}</p>}
        <h1 className="mt-4 font-serif text-[clamp(28px,5vw,44px)] font-light leading-[1.12] tracking-[-0.01em]">{cover.title}</h1>
        {cover.subtitle && <p className="mt-4 max-w-md font-serif text-[clamp(15px,2.2vw,19px)] text-paper/75">{cover.subtitle}</p>}
        {cover.verse && <p className="mt-8 font-serif text-[15px] text-gold-light">{cover.verse}</p>}
      </div>
      <div className="text-center">
        <p className="font-serif text-[18px]">{cover.preacher}</p>
        <p className="mt-1 text-[13px] text-paper/65">
          {cover.date}
          {cover.church ? ` — ${cover.church}` : ""}
        </p>
      </div>
    </Page>
  );
}

function Toc({ toc }: { toc: DocumentModel["toc"] }) {
  return (
    <Page className="px-[11%] py-[10%]">
      <h2 className="font-serif text-[28px] font-medium text-night-900">Sommaire</h2>
      <nav aria-label="Sommaire du document" className="mt-8">
        <ol className="flex flex-col">
          {toc.map((t) => (
            <li key={t.anchor} className={t.level === 1 ? "mt-3 first:mt-0" : "ml-6 mt-1"}>
              <a href={`#doc-${t.anchor}`} className={`hover:text-gold hover:underline hover:underline-offset-4 ${t.level === 1 ? "font-serif text-[17px] text-night-900" : "text-[14px] text-slate"}`}>
                {t.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <p className="mt-12 border-t border-mist pt-4 text-[12px] leading-relaxed text-slate">
        Ce livret a été préparé à partir de la transcription de l'enseignement. Les résumés et les pistes de réflexion ont été
        rédigés avec l'aide d'une intelligence artificielle et relus ; les paroles du prédicateur sont citées entre guillemets,
        mot pour mot, avec leur moment dans l'enregistrement.
      </p>
    </Page>
  );
}

function Blocks({ blocks, chapterAnchor }: { blocks: ContentBlock[]; chapterAnchor: string }) {
  let h = 0;
  return (
    <div className="flex flex-col gap-3">
      {blocks.map((b, i) => {
        if (b.kind === "heading") {
          h++;
          return (
            <h4 key={i} id={`doc-${chapterAnchor}-${h}`} className="mt-3 font-serif text-[17px] font-medium text-night-900">
              {b.text}
            </h4>
          );
        }
        if (b.kind === "list") return <Bullets key={i} items={b.items} />;
        return (
          <p key={i} className="text-justify hyphens-auto">
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2.5">
          <span aria-hidden="true" className="mt-[0.72em] h-1 w-1 shrink-0 rounded-full bg-gold" />
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}

function Box({ title, children, tone = "gold" }: { title: string; children: ReactNode; tone?: "gold" | "night" }) {
  return (
    <aside className={`rounded-md px-5 py-4 ${tone === "gold" ? "bg-gold-soft/70" : "bg-paper border border-mist"}`}>
      <p className="mb-2 text-[12.5px] font-semibold text-night-800">{title}</p>
      <div className="text-[14.5px]">{children}</div>
    </aside>
  );
}

function Chapter({ ch }: { ch: DocChapter }) {
  return (
    <section id={`doc-${ch.anchor}`} className="scroll-mt-24 border-t border-mist pt-12 first:border-t-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-serif text-[15px] text-gold">Chapitre {ch.number}</p>
        {ch.timeRange && <p className="text-[12px] tabular-nums text-slate">{ch.timeRange}</p>}
      </div>
      <h3 className="mt-1 font-serif text-[26px] font-medium leading-tight text-night-900">{ch.title}</h3>
      {ch.subtitle && <p className="mt-1 font-serif text-[16px] text-slate">{ch.subtitle}</p>}

      {ch.summary && <p className="mt-6 font-serif text-[16.5px] leading-[1.7] text-night-800">{ch.summary}</p>}
      {ch.content.length > 0 && (
        <div className="mt-6">
          <Blocks blocks={ch.content} chapterAnchor={ch.anchor} />
        </div>
      )}

      {ch.pastorQuotes.length > 0 && (
        <div className="mt-8 flex flex-col gap-4">
          {ch.pastorQuotes.map((q, i) => (
            <blockquote key={i} className="border-l-2 border-gold pl-5">
              <p className="font-serif text-[16.5px] leading-relaxed text-night-900">« {q.text} »</p>
              <p className="mt-1 text-[11.5px] tabular-nums text-slate">— {q.time}</p>
            </blockquote>
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-col gap-4">
        {ch.refs.length > 0 && (
          <Box title="Références bibliques" tone="night">
            <ul className="flex flex-col gap-2">
              {ch.refs.map((r, i) => (
                <li key={i}>
                  <span className="font-serif font-medium text-night-900">{r.reference}</span>
                  <span className="text-slate"> ({r.kind})</span>
                  {r.spoken && <span className="block font-serif text-[14px] text-night-800">« {r.spoken} »</span>}
                </li>
              ))}
            </ul>
          </Box>
        )}
        {ch.keyPoints.length > 0 && (
          <Box title="À retenir">
            <Bullets items={ch.keyPoints} />
          </Box>
        )}
        {ch.arguments.length > 0 && (
          <div>
            <p className="mb-2 text-[13px] font-semibold text-night-800">Arguments présentés</p>
            <Bullets items={ch.arguments} />
          </div>
        )}
        {ch.applications.length > 0 && (
          <div>
            <p className="mb-2 text-[13px] font-semibold text-night-800">Applications pratiques</p>
            <Bullets items={ch.applications} />
          </div>
        )}
      </div>
    </section>
  );
}

export function DocumentPreview({ doc }: { doc: DocumentModel }) {
  return (
    <div className="flex flex-col gap-8 rounded-[var(--radius-card)] bg-[#e9e7e1] px-3 py-8 sm:px-8">
      <Cover cover={doc.cover} />
      <Toc toc={doc.toc} />
      <Page className="px-[11%] py-[10%] text-[15.5px] leading-[1.7] text-night-900">
        <div className="flex flex-col gap-14">
          {doc.introduction && (
            <section id="doc-introduction" className="scroll-mt-24">
              <h2 className="font-serif text-[28px] font-medium">Introduction</h2>
              {(doc.introduction.centralTheme || doc.introduction.objective) && (
                <div className="mt-6">
                  <Box title="En bref">
                    {doc.introduction.centralTheme && (
                      <p>
                        <span className="font-semibold">Thème central : </span>
                        {doc.introduction.centralTheme}
                      </p>
                    )}
                    {doc.introduction.objective && (
                      <p className="mt-1">
                        <span className="font-semibold">Objectif : </span>
                        {doc.introduction.objective}
                      </p>
                    )}
                  </Box>
                </div>
              )}
              {doc.introduction.text && <p className="mt-6 text-justify hyphens-auto">{doc.introduction.text}</p>}
            </section>
          )}

          {doc.chapters.length > 0 ? (
            <div className="flex flex-col gap-14">
              {doc.chapters.map((ch) => (
                <Chapter key={ch.id} ch={ch} />
              ))}
            </div>
          ) : (
            <p className="text-slate">Aucun chapitre pour l'instant.</p>
          )}

          {doc.conclusion && (
            <section id="doc-conclusion" className="scroll-mt-24 border-t border-mist pt-12">
              <h2 className="font-serif text-[28px] font-medium">Conclusion</h2>
              {doc.conclusion.synthesis && <p className="mt-6 text-justify hyphens-auto">{doc.conclusion.synthesis}</p>}
              <div className="mt-8 flex flex-col gap-6">
                {doc.conclusion.exhortations.length > 0 && (
                  <div>
                    <p className="mb-2 text-[13px] font-semibold text-night-800">Principales exhortations</p>
                    <Bullets items={doc.conclusion.exhortations} />
                  </div>
                )}
                {doc.conclusion.lessons.length > 0 && (
                  <Box title="Leçons à retenir">
                    <Bullets items={doc.conclusion.lessons} />
                  </Box>
                )}
                {doc.conclusion.reflectionQuestions.length > 0 && (
                  <div>
                    <p className="mb-2 text-[13px] font-semibold text-night-800">Questions de réflexion</p>
                    <ol className="flex list-decimal flex-col gap-1.5 pl-5 marker:font-serif marker:text-gold">
                      {doc.conclusion.reflectionQuestions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {doc.conclusion.applications.length > 0 && (
                  <div>
                    <p className="mb-2 text-[13px] font-semibold text-night-800">Applications pratiques</p>
                    <Bullets items={doc.conclusion.applications} />
                  </div>
                )}
                {doc.conclusion.notes && <p className="whitespace-pre-line border-t border-mist pt-6 font-serif text-[16px]">{doc.conclusion.notes}</p>}
              </div>
            </section>
          )}

          {doc.transcript && (
            <section id="doc-annexe" className="scroll-mt-24 border-t border-mist pt-12">
              <h2 className="font-serif text-[28px] font-medium">Annexe : transcription intégrale</h2>
              <div className="mt-6 flex flex-col gap-2 text-[13.5px] leading-relaxed">
                {doc.transcript.map((t, i) => (
                  <p key={i} className="grid grid-cols-[52px_1fr] gap-3">
                    <span className="tabular-nums text-slate-light">{t.time}</span>
                    <span>{t.text}</span>
                  </p>
                ))}
              </div>
            </section>
          )}
        </div>
      </Page>
    </div>
  );
}
