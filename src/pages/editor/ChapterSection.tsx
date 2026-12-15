// Édition d'un chapitre : textes (sauvegarde automatique), paroles du prédicateur et références
// bibliques (vérifiées par le serveur), déplacement et suppression.
import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import type { BibleRefDto, ChapterDto, QuotationType, SermonStructure } from "../../../shared/types";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { api, ApiRequestError } from "../../lib/api";
import { useAutosave } from "../../lib/autosave";
import { formatTimestamp } from "../../lib/format";
import { AutoTextarea, ListArea, SaveIndicator, TextArea, TextInput, TimeInput } from "./fields";
import { SectionHeader } from "./sections";

type ChapterPatch = Partial<Omit<ChapterDto, "id" | "number" | "origin" | "refs">>;

interface Props {
  sermonId: string;
  chapter: ChapterDto;
  index: number;
  count: number;
  onLocalChange: (c: ChapterDto) => void;
  onStructure: (s: SermonStructure) => void;
  onMove: (direction: -1 | 1) => Promise<void>;
  onDeleted: () => void;
}

const errorMessage = (e: unknown) => (e instanceof ApiRequestError ? e.message : "L'action a échoué. Vérifiez votre connexion.");

export function ChapterSection({ sermonId, chapter, index, count, onLocalChange, onStructure, onMove, onDeleted }: Props) {
  const [c, setC] = useState(chapter);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { status, queue, flush } = useAutosave<ChapterPatch>((patch) =>
    api(`/sermons/${sermonId}/chapters/${chapter.id}`, { method: "PATCH", json: patch }),
  );

  const update = (patch: ChapterPatch, send = true) => {
    const next = { ...c, ...patch, origin: c.origin === "ai" ? ("ai_edited" as const) : c.origin };
    setC(next);
    onLocalChange(next);
    if (send) queue(patch);
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try {
      await flush();
      await fn();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionHeader
        title={`Chapitre ${index + 1}`}
        intro={c.origin === "manual" ? "Chapitre ajouté à la main." : c.origin === "ai_edited" ? "Proposé par l'IA, modifié par vous." : "Proposé par l'IA."}
        status={<SaveIndicator status={status} />}
      />

      <div className="mb-8 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={busy || index === 0} icon={<ArrowUp size={15} aria-hidden="true" />} onClick={() => void run(() => onMove(-1))}>
          Monter
        </Button>
        <Button variant="secondary" size="sm" disabled={busy || index === count - 1} icon={<ArrowDown size={15} aria-hidden="true" />} onClick={() => void run(() => onMove(1))}>
          Descendre
        </Button>
        <Button variant="ghost" size="sm" className="text-danger! hover:bg-danger-soft!" disabled={busy} icon={<Trash2 size={15} aria-hidden="true" />} onClick={() => setConfirmDelete(true)}>
          Supprimer le chapitre
        </Button>
      </div>
      {actionError && (
        <p role="alert" className="mb-6 rounded-[var(--radius-control)] bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          {actionError}
        </p>
      )}

      <div className="flex flex-col gap-5">
        <TextInput label="Titre" value={c.title} onChange={(v) => update({ title: v }, v.trim().length > 0)} maxLength={200} serif />
        <TextInput label="Sous-titre" value={c.subtitle ?? ""} onChange={(v) => update({ subtitle: v || null })} maxLength={250} />
        <div className="flex flex-wrap gap-5">
          <TimeInput label="Début" value={c.start} onChange={(v) => update({ start: v })} />
          <TimeInput label="Fin" value={c.end} onChange={(v) => update({ end: v })} />
        </div>
        <TextArea label="Résumé" value={c.summary} onChange={(v) => update({ summary: v })} minRows={4} maxLength={8000} />
        <TextArea
          label="Développement"
          value={c.content}
          onChange={(v) => update({ content: v })}
          minRows={8}
          maxLength={30000}
          hint="Commencez une ligne par « ### » pour un sous-titre, par « - » pour un élément de liste. Laissez une ligne vide entre deux paragraphes."
        />
        <ListArea key={`arg-${chapter.id}`} label="Arguments présentés" items={c.arguments} onChange={(v) => update({ arguments: v })} />
        <ListArea key={`kp-${chapter.id}`} label="Points essentiels" items={c.keyPoints} onChange={(v) => update({ keyPoints: v })} />
        <ListArea key={`app-${chapter.id}`} label="Applications pratiques" items={c.applications} onChange={(v) => update({ applications: v })} />
      </div>

      <Quotes sermonId={sermonId} chapter={c} onSaved={(quotes) => update({ pastorQuotes: quotes }, false)} />
      <References sermonId={sermonId} chapterId={chapter.id} refs={chapter.refs} onStructure={onStructure} />

      <div className="mt-10">
        <TextArea label="Notes personnelles" value={c.personalNotes ?? ""} onChange={(v) => update({ personalNotes: v || null })} maxLength={10000} hint="Pour vous uniquement : elles n'apparaissent pas dans le document." />
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Supprimer ce chapitre ?"
        confirmLabel="Supprimer"
        busy={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          void run(async () => {
            const r = await api<{ structure: SermonStructure }>(`/sermons/${sermonId}/chapters/${chapter.id}`, { method: "DELETE" });
            setConfirmDelete(false);
            onStructure(r.structure);
            onDeleted();
          })
        }
      >
        « {c.title} » sera supprimé. Ses références bibliques seront rattachées au chapitre voisin. La transcription n'est pas touchée.
      </ConfirmDialog>
    </>
  );
}

// ── Paroles du prédicateur ──────────────────────────────────────────────────────────────

function Quotes({ sermonId, chapter, onSaved }: { sermonId: string; chapter: ChapterDto; onSaved: (q: ChapterDto["pastorQuotes"]) => void }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(quotes: Array<{ text: string }>) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ pastorQuotes: ChapterDto["pastorQuotes"] }>(`/sermons/${sermonId}/chapters/${chapter.id}`, {
        method: "PATCH",
        json: { pastorQuotes: quotes },
      });
      onSaved(r.pastorQuotes);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`q-${chapter.id}`} className="mt-12">
      <h3 id={`q-${chapter.id}`} className="font-serif text-lg font-medium text-night-900">
        Paroles du prédicateur
      </h3>
      <p className="mt-1 text-sm text-slate">Citées mot pour mot. Une phrase n'est acceptée que si elle figure telle quelle dans la transcription.</p>
      <ul className="mt-4 flex flex-col gap-3">
        {chapter.pastorQuotes.map((q, i) => (
          <li key={i} className="flex items-start gap-3 border-l-2 border-gold pl-4">
            <div className="min-w-0 flex-1">
              <p className="font-serif text-[16px] leading-relaxed text-night-900">« {q.text} »</p>
              <p className="text-xs tabular-nums text-slate">{formatTimestamp(q.start)}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Retirer cette citation"
              disabled={busy}
              icon={<X size={15} aria-hidden="true" />}
              onClick={() => void save(chapter.pastorQuotes.filter((_, j) => j !== i))}
            />
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-col gap-2">
        <AutoTextarea aria-label="Nouvelle citation" value={draft} onChange={setDraft} minRows={2} placeholder="Collez ici une phrase copiée depuis la transcription…" className="font-serif" />
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || draft.trim().split(/\s+/).length < 6}
            icon={<Plus size={15} aria-hidden="true" />}
            onClick={() =>
              void save([...chapter.pastorQuotes, { text: draft }]).then((ok) => {
                if (ok) setDraft("");
              })
            }
          >
            Ajouter la citation
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

// ── Références bibliques ────────────────────────────────────────────────────────────────

const TYPE_LABEL: Record<QuotationType, string> = {
  explicit_quote: "Passage lu ou cité",
  reference: "Référence mentionnée",
  allusion: "Allusion",
};

interface RefDraft {
  book: string;
  chapter: string;
  verseStart: string;
  verseEnd: string;
  type: QuotationType;
  quotation: string;
}

/** « Jean 15:5-8 » → champs ; tolérant (« Jean 15 », « 1 Jean 4.8 »). */
function draftFromRef(r?: BibleRefDto): RefDraft {
  if (!r) return { book: "", chapter: "", verseStart: "", verseEnd: "", type: "reference", quotation: "" };
  const m = r.reference.match(/^(.+?)\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/);
  return {
    book: m?.[1] ?? r.reference,
    chapter: m?.[2] ?? "",
    verseStart: m?.[3] ?? "",
    verseEnd: m?.[4] ?? "",
    type: r.type,
    quotation: r.quotation ?? "",
  };
}

const num = (s: string) => (s.trim() ? Number(s) : null);

function RefForm({ initial, onSubmit, onCancel, submitLabel }: { initial: RefDraft; onSubmit: (d: RefDraft) => Promise<void>; onCancel: () => void; submitLabel: string }) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = "h-10 rounded-[var(--radius-control)] border border-mist bg-white px-3 text-[15px] focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40";
  return (
    <form
      className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-mist bg-paper/60 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        onSubmit(d)
          .catch((err: unknown) => setError(errorMessage(err)))
          .finally(() => setBusy(false));
      }}
    >
      <div className="flex flex-wrap gap-2">
        <input aria-label="Livre" placeholder="Livre (ex. Jean)" className={`${field} w-44`} value={d.book} onChange={(e) => setD({ ...d, book: e.target.value })} required />
        <input aria-label="Chapitre" placeholder="Chap." inputMode="numeric" className={`${field} w-20`} value={d.chapter} onChange={(e) => setD({ ...d, chapter: e.target.value.replace(/\D/g, "") })} />
        <input aria-label="Premier verset" placeholder="Verset" inputMode="numeric" className={`${field} w-20`} value={d.verseStart} onChange={(e) => setD({ ...d, verseStart: e.target.value.replace(/\D/g, "") })} />
        <input aria-label="Dernier verset" placeholder="à" inputMode="numeric" className={`${field} w-16`} value={d.verseEnd} onChange={(e) => setD({ ...d, verseEnd: e.target.value.replace(/\D/g, "") })} />
        <select aria-label="Type de référence" className={field} value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as QuotationType })}>
          {(Object.keys(TYPE_LABEL) as QuotationType[]).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
      <AutoTextarea
        aria-label="Mots prononcés par le prédicateur"
        value={d.quotation}
        onChange={(v) => setD({ ...d, quotation: v })}
        minRows={2}
        placeholder={d.type === "explicit_quote" ? "Obligatoire : les mots exacts lus par le prédicateur, copiés depuis la transcription" : "Facultatif : les mots exacts du prédicateur, copiés depuis la transcription"}
        className="font-serif"
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !d.book.trim()} icon={<Check size={15} aria-hidden="true" />}>
          {busy ? "Vérification…" : submitLabel}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function References({ sermonId, chapterId, refs, onStructure }: { sermonId: string; chapterId: string; refs: BibleRefDto[]; onStructure: (s: SermonStructure) => void }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payload = (d: RefDraft) => ({
    chapterId,
    book: d.book,
    chapter: num(d.chapter),
    verseStart: num(d.verseStart),
    verseEnd: num(d.verseEnd),
    type: d.type,
    quotation: d.quotation.trim() || null,
  });

  return (
    <section aria-labelledby={`r-${chapterId}`} className="mt-12">
      <h3 id={`r-${chapterId}`} className="font-serif text-lg font-medium text-night-900">
        Références bibliques
      </h3>
      <p className="mt-1 text-sm text-slate">Le livre et le chapitre sont vérifiés. « Passage lu ou cité » exige les mots exacts prononcés.</p>
      <ul className="mt-4 flex flex-col gap-2">
        {refs.map((r) =>
          editing === r.id ? (
            <li key={r.id}>
              <RefForm
                initial={draftFromRef(r)}
                submitLabel="Enregistrer"
                onCancel={() => setEditing(null)}
                onSubmit={async (d) => {
                  const res = await api<{ structure: SermonStructure }>(`/sermons/${sermonId}/references/${r.id}`, { method: "PATCH", json: payload(d) });
                  onStructure(res.structure);
                  setEditing(null);
                }}
              />
            </li>
          ) : (
            <li key={r.id} className="flex items-start gap-3 rounded-[var(--radius-control)] border border-mist bg-white px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-serif text-[16px] font-medium text-night-900">{r.reference}</span>
                  <span className="text-xs text-slate">{TYPE_LABEL[r.type]}</span>
                  <span className="text-xs text-slate-light">
                    {r.source === "manual" ? "ajoutée ou corrigée par vous" : r.source === "detected" ? "repérée dans la transcription" : "proposée par l'IA"}
                  </span>
                </p>
                {r.quotation && <p className="mt-1 font-serif text-[14px] text-night-800">« {r.quotation} »</p>}
                {!r.verified && r.source === "ai" && (
                  <label className="mt-1.5 inline-flex items-center gap-2 text-xs text-slate">
                    <input
                      type="checkbox"
                      className="accent-[var(--color-night-800)]"
                      onChange={async () => {
                        try {
                          const res = await api<{ structure: SermonStructure }>(`/sermons/${sermonId}/references/${r.id}`, { method: "PATCH", json: { verified: true } });
                          onStructure(res.structure);
                        } catch (e) {
                          setError(errorMessage(e));
                        }
                      }}
                    />
                    J'ai vérifié cette référence
                  </label>
                )}
              </div>
              <Button variant="ghost" size="sm" aria-label={`Corriger ${r.reference}`} icon={<Pencil size={14} aria-hidden="true" />} onClick={() => setEditing(r.id)} />
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Retirer ${r.reference}`}
                icon={<Trash2 size={14} aria-hidden="true" />}
                onClick={async () => {
                  try {
                    const res = await api<{ structure: SermonStructure }>(`/sermons/${sermonId}/references/${r.id}`, { method: "DELETE" });
                    onStructure(res.structure);
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              />
            </li>
          ),
        )}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-3">
        {editing === "new" ? (
          <RefForm
            initial={draftFromRef()}
            submitLabel="Ajouter"
            onCancel={() => setEditing(null)}
            onSubmit={async (d) => {
              const res = await api<{ structure: SermonStructure }>(`/sermons/${sermonId}/references`, { method: "POST", json: payload(d) });
              onStructure(res.structure);
              setEditing(null);
            }}
          />
        ) : (
          <Button variant="secondary" size="sm" icon={<Plus size={15} aria-hidden="true" />} onClick={() => setEditing("new")}>
            Ajouter une référence
          </Button>
        )}
      </div>
    </section>
  );
}
