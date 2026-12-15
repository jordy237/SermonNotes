// Bibliothèque des enseignements : recherche plein texte, filtres, tri, vue cartes ou liste.
// L'état (recherche, filtres, tri) vit dans l'adresse de la page : le bouton « Retour » et le
// partage d'un lien gardent la recherche.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { BookMarked, ChevronDown, LayoutGrid, SlidersHorizontal, Library, List, Plus, Search, X } from "lucide-react";
import { HL_START, splitHighlights, type LibrarySort, type SearchScope } from "../../shared/library";
import type { LibraryFacets, LibraryItem, LibraryResult } from "../../shared/types";
import { ButtonLink, Button } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { SermonStatusBadge } from "../components/ui/StatusBadge";
import { Spinner } from "../components/ui/Spinner";
import { SermonDateBlock } from "../components/library/SermonDateBlock";
import { SermonActions } from "../components/library/SermonActions";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDuration } from "../lib/format";
import { forgetSelectedFile } from "../lib/selected-files";
import { t } from "../i18n";

type View = "cards" | "list";
const VIEW_KEY = "sermonnotes.library.view";
const FILTER_KEYS = ["preacher", "church", "context", "year", "book", "status"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function LibraryPage() {
  const L = t().library;
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || user?.role === "editor";
  const isAdmin = user?.role === "admin";
  const [params, setParams] = useSearchParams();

  const q = params.get("q") ?? "";
  const scope = (params.get("dans") as SearchScope | null) ?? "all";
  const sort = (params.get("tri") as LibrarySort | null) ?? (q ? "relevance" : "date_desc");
  const everyone = isAdmin && params.get("tous") === "1";
  const filters = useMemo(
    () => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ""])) as Record<FilterKey, string>,
    [params],
  );
  const activeFilters = FILTER_KEYS.filter((k) => filters[k]).length;

  const [draft, setDraft] = useState(q);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<View>(readView);
  const [facets, setFacets] = useState<LibraryFacets | null>(null);
  const [result, setResult] = useState<LibraryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<LibraryItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const requestId = useRef(0);

  // Paramètres envoyés à l'API (noms internes) à partir de l'adresse (noms français).
  const apiQuery = useMemo(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (q && scope !== "all") p.set("scope", scope);
    for (const k of FILTER_KEYS) if (filters[k]) p.set(k, filters[k]);
    p.set("sort", sort);
    if (everyone) p.set("all", "1");
    return p;
  }, [q, scope, filters, sort, everyone]);

  const update = useCallback(
    (changes: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  // Saisie : la recherche part 300 ms après la dernière frappe.
  useEffect(() => setDraft(q), [q]);
  useEffect(() => {
    if (draft.trim() === q) return;
    const timer = setTimeout(() => update({ q: draft.trim() || null, tri: null }), 300);
    return () => clearTimeout(timer);
  }, [draft, q, update]);

  const loadFacets = useCallback(async () => {
    try {
      setFacets(await api<LibraryFacets>(`/library/facets${everyone ? "?all=1" : ""}`));
    } catch {
      /* les filtres restent vides ; la liste affiche sa propre erreur */
    }
  }, [everyone]);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const r = await api<LibraryResult>(`/library?${apiQuery.toString()}`);
      if (id === requestId.current) setResult(r);
    } catch (e) {
      if (id === requestId.current) setError(e instanceof ApiRequestError && e.status < 500 ? e.message : L.loadError);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [apiQuery, L.loadError]);

  useEffect(() => void loadFacets(), [loadFacets]);
  useEffect(() => void load(), [load]);

  async function loadMore() {
    if (!result) return;
    setLoadingMore(true);
    const p = new URLSearchParams(apiQuery);
    p.set("offset", String(result.items.length));
    try {
      const r = await api<LibraryResult>(`/library?${p.toString()}`);
      setResult((prev) => (prev ? { ...r, items: [...prev.items, ...r.items] } : r));
    } catch {
      setError(L.loadError);
    } finally {
      setLoadingMore(false);
    }
  }

  function chooseView(v: View) {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* préférence non mémorisée : sans conséquence */
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/sermons/${encodeURIComponent(toDelete.id)}`, { method: "DELETE" });
      forgetSelectedFile(toDelete.id);
      setToDelete(null);
      void load();
      void loadFacets();
    } catch (e) {
      setDeleteError(e instanceof ApiRequestError ? e.message : "La suppression a échoué.");
    } finally {
      setDeleting(false);
    }
  }

  const libraryEmpty = facets?.total === 0 && !everyone;
  const searching = Boolean(q) || activeFilters > 0;

  return (
    <>
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-[32px] font-medium tracking-[-0.015em] text-night-900">{t().nav.library}</h1>
          <p className="mt-2 max-w-2xl text-slate">{L.intro}</p>
        </div>
        {canEdit && (
          <ButtonLink to="/enseignements/nouveau" icon={<Plus size={17} aria-hidden="true" />}>
            {t().dashboard.newSermon}
          </ButtonLink>
        )}
      </header>

      {libraryEmpty ? (
        <div className="mt-12 rounded-[var(--radius-card)] border border-dashed border-slate-light/60 px-6 py-16 text-center">
          <Library className="mx-auto text-gold" size={30} strokeWidth={1.5} aria-hidden="true" />
          <h2 className="mt-4 font-serif text-xl font-medium text-night-900">{L.emptyTitle}</h2>
          <p className="mx-auto mt-2 max-w-sm text-slate">{L.emptyText}</p>
          {canEdit && (
            <ButtonLink to="/enseignements/nouveau" variant="secondary" className="mt-6">
              {t().dashboard.recentEmptyAction}
            </ButtonLink>
          )}
        </div>
      ) : (
        <>
          {/* Recherche */}
          <section role="search" className="mt-10" aria-label={L.searchLabel}>
            <div className="flex flex-col gap-3 md:flex-row">
              <div className="relative flex-1">
                <Search size={19} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate" />
                <label htmlFor="library-q" className="sr-only">{L.searchLabel}</label>
                <input
                  id="library-q"
                  type="search"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") update({ q: draft.trim() || null, tri: null });
                  }}
                  placeholder={L.searchPlaceholder}
                  autoComplete="off"
                  maxLength={200}
                  className="h-12 w-full rounded-[var(--radius-control)] border border-mist bg-white pl-11 pr-11 [&::-webkit-search-cancel-button]:appearance-none text-[16px] text-night-900 placeholder:text-slate-light focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40"
                />
                {draft && (
                  <button
                    type="button"
                    aria-label="Effacer la recherche"
                    onClick={() => {
                      setDraft("");
                      update({ q: null, tri: null });
                    }}
                    className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-slate hover:bg-paper-dim hover:text-night-900"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
              <Select
                id="library-scope"
                label={L.scopeLabel}
                inline
                value={scope}
                onChange={(v) => update({ dans: v === "all" ? null : v })}
                options={(Object.keys(L.scopes) as SearchScope[]).map((k) => ({ value: k, label: L.scopes[k] }))}
              />
            </div>

            {/* Filtres (repliés sur téléphone) */}
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="library-filters"
              onClick={() => setFiltersOpen((o) => !o)}
              className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-night-800 md:hidden"
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {activeFilters ? `${L.filtersButton} (${activeFilters})` : L.filtersButton}
              <ChevronDown size={15} aria-hidden="true" className={`transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
            </button>
            <div id="library-filters" className={`mt-4 grid-cols-2 gap-3 sm:grid-cols-3 md:mt-5 md:grid lg:grid-cols-6 ${filtersOpen ? "grid" : "hidden"}`}>
              <FacetSelect id="f-preacher" label={L.filters.preacher} any={L.filters.any} value={filters.preacher}
                values={facets?.preachers} onChange={(v) => update({ preacher: v })} />
              <FacetSelect id="f-church" label={L.filters.church} any={L.filters.anyF} value={filters.church}
                values={facets?.churches} onChange={(v) => update({ church: v })} />
              <FacetSelect id="f-context" label={L.filters.context} any={L.filters.any} value={filters.context}
                values={facets?.contexts} onChange={(v) => update({ context: v })} />
              <FacetSelect id="f-year" label={L.filters.year} any={L.filters.anyF} value={filters.year}
                values={facets?.years} onChange={(v) => update({ year: v })} />
              <FacetSelect id="f-book" label={L.filters.book} any={L.filters.any} value={filters.book}
                values={facets?.books} onChange={(v) => update({ book: v })} />
              <FacetSelect id="f-status" label={L.filters.status} any={L.filters.any} value={filters.status}
                values={facets?.statuses} labelOf={(v) => L.statusGroups[v as keyof typeof L.statusGroups] ?? v}
                onChange={(v) => update({ status: v })} />
            </div>
          </section>

          {/* Barre de résultats : nombre, tri, affichage */}
          <div className="mt-8 flex flex-col gap-4 border-b border-mist pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <p className="text-sm text-night-900" aria-live="polite">
                <span className="font-medium">
                  {result ? (searching ? L.found(result.total) : L.count(result.total)) : " "}
                </span>
              </p>
              {activeFilters > 0 && (
                <button
                  type="button"
                  onClick={() => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))}
                  className="text-sm font-medium text-night-700 underline underline-offset-4 hover:text-night-900"
                >
                  {L.filters.clear}
                </button>
              )}
              {isAdmin && (
                <label className="inline-flex items-center gap-2 text-sm text-slate">
                  <input
                    type="checkbox"
                    checked={everyone}
                    onChange={(e) => update({ tous: e.target.checked ? "1" : null })}
                    className="h-4 w-4 accent-night-900"
                  />
                  {L.filters.everyone}
                </label>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Select
                id="library-sort"
                label={L.sortLabel}
                inline
                value={sort}
                onChange={(v) => update({ tri: v })}
                options={(Object.keys(L.sorts) as LibrarySort[])
                  .filter((k) => k !== "relevance" || q)
                  .map((k) => ({ value: k, label: L.sorts[k] }))}
              />
              <div role="group" aria-label={L.view.label} className="flex rounded-[var(--radius-control)] bg-paper-dim p-0.5">
                {(["cards", "list"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    title={L.view[v]}
                    onClick={() => chooseView(v)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 text-sm transition-colors ${
                      view === v ? "bg-white font-medium text-night-900 shadow-sm" : "text-slate hover:text-night-900"
                    }`}
                  >
                    {v === "cards" ? <LayoutGrid size={15} aria-hidden="true" /> : <List size={15} aria-hidden="true" />}
                    <span className="hidden sm:inline">{L.view[v]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Résultats */}
          <div className="mt-6" aria-busy={loading}>
            {error ? (
              <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] bg-danger-soft px-5 py-4 text-danger sm:flex-row sm:items-center sm:justify-between">
                <p>{error}</p>
                <Button variant="secondary" size="sm" onClick={() => void load()}>{L.retry}</Button>
              </div>
            ) : !result ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : result.items.length === 0 ? (
              <div className="rounded-[var(--radius-card)] border border-dashed border-slate-light/60 px-6 py-14 text-center">
                <Search className="mx-auto text-gold" size={26} strokeWidth={1.5} aria-hidden="true" />
                <h2 className="mt-4 font-serif text-xl font-medium text-night-900">{L.noMatchTitle}</h2>
                <p className="mx-auto mt-2 max-w-sm text-slate">{L.noMatchText}</p>
                {activeFilters > 0 && (
                  <Button variant="secondary" className="mt-6" onClick={() => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))}>
                    {L.filters.clear}
                  </Button>
                )}
              </div>
            ) : (
              <div className={`transition-opacity ${loading ? "opacity-60" : ""}`}>
                {view === "cards" ? (
                  <ul className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
                    {result.items.map((it) => (
                      <li key={it.id}>
                        <SermonCard item={it} canEdit={canEdit} onDelete={setToDelete} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <SermonList items={result.items} canEdit={canEdit} onDelete={setToDelete} />
                )}
                {result.items.length < result.total && (
                  <div className="mt-8 flex justify-center">
                    <Button variant="secondary" onClick={() => void loadMore()} disabled={loadingMore}>
                      {loadingMore ? "Chargement…" : L.more(result.items.length, result.total)}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title={L.deleteTitle}
        confirmLabel={L.actions.delete}
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          setToDelete(null);
          setDeleteError(null);
        }}
      >
        {toDelete ? L.deleteText(toDelete.title) : ""}
        {deleteError && <span className="mt-2 block text-danger">{deleteError}</span>}
      </ConfirmDialog>
    </>
  );
}

// ── Contrôles ─────────────────────────────────────────────────────────────────────────────

const selectClass =
  "h-10 w-full appearance-none truncate rounded-[var(--radius-control)] border border-mist bg-white pl-3 pr-8 text-sm text-night-900 focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40 disabled:opacity-60";

/** Liste déroulante native (accessible, adaptée au mobile) avec une flèche dessinée. */
function NativeSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative min-w-0">
      <select {...props} />
      <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate" />
    </div>
  );
}

function Select({ id, label, value, options, onChange, inline }: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
  inline?: boolean;
}) {
  return (
    <div className={inline ? "flex items-center gap-2" : "flex flex-col gap-1"}>
      <label htmlFor={id} className={inline ? "whitespace-nowrap text-sm text-slate" : "text-[13px] text-slate"}>{label}</label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`${selectClass} ${inline ? "h-12 min-w-[190px] md:h-10" : ""}`}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </NativeSelect>
    </div>
  );
}

function FacetSelect({ id, label, any, value, values, onChange, labelOf = (v) => v }: {
  id: string;
  label: string;
  any: string;
  value: string;
  values: Array<{ value: string; count: number }> | undefined;
  onChange: (v: string | null) => void;
  labelOf?: (v: string) => string;
}) {
  const list = values ?? [];
  // Une valeur venue d'un lien mais absente des données reste sélectionnable (et visible).
  const missing = value && !list.some((v) => v.value === value);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={`text-[13px] ${value ? "font-medium text-night-900" : "text-slate"}`}>{label}</label>
      <NativeSelect
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value || null)}
        disabled={!values}
        className={`${selectClass} ${value ? "border-gold bg-gold-soft/50" : ""}`}
      >
        <option value="">{any}</option>
        {missing && <option value={value}>{labelOf(value)}</option>}
        {list.map((v) => (
          <option key={v.value} value={v.value}>{`${labelOf(v.value)} (${v.count})`}</option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Mémorise la recherche en cours pour que la fiche puisse y revenir. */
export function useBackState() {
  const location = useLocation();
  return { back: `/bibliotheque${location.search}` };
}

// ── Résultats ─────────────────────────────────────────────────────────────────────────────

function Snippet({ text, title }: { text: string | null; title: string }) {
  if (!text || !text.includes(HL_START)) return null;
  const parts = splitHighlights(text);
  // Le titre surligné n'apporte rien : il est déjà affiché.
  if (parts.map((p) => p.text).join("").trim() === title.trim()) return null;
  return (
    <p className="mt-3 line-clamp-3 border-l-2 border-gold-light pl-3 font-serif text-[14.5px] italic leading-relaxed text-night-800">
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-[2px] bg-gold-soft not-italic font-medium text-night-900 [box-shadow:0_0_0_2px_var(--color-gold-soft)]">{p.text}</mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  );
}

function Meta({ item }: { item: LibraryItem }) {
  return (
    <p className="mt-1 text-[13.5px] text-slate">
      {item.preacher}
      {item.church ? `, ${item.church}` : ""}
    </p>
  );
}

function SermonCard({ item, canEdit, onDelete }: { item: LibraryItem; canEdit: boolean; onDelete: (i: LibraryItem) => void }) {
  const L = t().library;
  const href = `/enseignements/${encodeURIComponent(item.id)}`;
  const back = useBackState();
  return (
    <article className="group relative flex h-full flex-col rounded-[var(--radius-card)] bg-white px-5 pb-4 pt-5 ring-1 ring-mist transition-shadow hover:shadow-[0_10px_30px_-18px_rgba(17,29,54,0.45)]">
      <div className="flex items-start gap-4">
        <div className="w-[60px] shrink-0 border-r border-mist pr-4">
          <SermonDateBlock date={item.sermonDate} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-[19px] font-medium leading-snug text-night-900">
            <Link to={href} state={back} className="after:absolute after:inset-0 after:rounded-[var(--radius-card)] focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-gold">
              {item.title}
            </Link>
          </h2>
          <Meta item={item} />
        </div>
        <div className="-mr-2 -mt-1">
          <SermonActions item={item} canEdit={canEdit} onDelete={onDelete} />
        </div>
      </div>

      {(item.mainBibleReference || item.eventContext) && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-night-700">
          {item.mainBibleReference && (
            <span className="inline-flex items-center gap-1.5">
              <BookMarked size={14} className="text-gold" aria-hidden="true" />
              {item.mainBibleReference}
            </span>
          )}
          {item.eventContext && <span className="text-slate">{item.eventContext}</span>}
        </p>
      )}

      <Snippet text={item.snippet} title={item.title} />

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-4 text-[12.5px] text-slate">
        <SermonStatusBadge status={item.status} />
        {item.duration ? <span>{formatDuration(item.duration)}</span> : null}
        <span>{L.chapters(item.chapterCount)}</span>
        <span className="ml-auto">{L.added(shortDate(item.createdAt))}</span>
      </div>
      {item.ownerName && <p className="mt-2 text-[12px] text-slate">{item.ownerName}</p>}
    </article>
  );
}

function SermonList({ items, canEdit, onDelete }: { items: LibraryItem[]; canEdit: boolean; onDelete: (i: LibraryItem) => void }) {
  const L = t().library;
  const back = useBackState();
  const cols = "lg:grid-cols-[64px_minmax(0,1fr)_140px_76px_84px_160px_44px]";
  return (
    <div role="table" aria-label={t().nav.library} className="rounded-[var(--radius-card)] border border-mist bg-white">
      <div role="row" className={`hidden gap-4 border-b border-mist bg-paper px-5 py-2.5 text-[12.5px] text-slate lg:grid ${cols} rounded-t-[var(--radius-card)]`}>
        <span role="columnheader">Date</span>
        <span role="columnheader">Enseignement</span>
        <span role="columnheader">Contexte</span>
        <span role="columnheader">Durée</span>
        <span role="columnheader">Chapitres</span>
        <span role="columnheader">Statut</span>
        <span role="columnheader"><span className="sr-only">Actions</span></span>
      </div>
      <div role="rowgroup" className="divide-y divide-mist">
        {items.map((it) => (
          <div
            role="row"
            key={it.id}
            className={`relative grid grid-cols-[56px_minmax(0,1fr)_40px] items-start gap-x-4 lg:items-center gap-y-2 px-5 py-4 transition-colors hover:bg-paper ${cols}`}
          >
            <span role="cell" className="row-span-2 lg:row-span-1"><SermonDateBlock date={it.sermonDate} /></span>
            <div role="cell" className="min-w-0">
              <Link
                to={`/enseignements/${encodeURIComponent(it.id)}`}
                state={back}
                className="font-serif text-[17px] font-medium text-night-900 after:absolute after:inset-0 focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-gold"
              >
                {it.title}
              </Link>
              <Meta item={it} />
              <p className="text-[12px] text-slate">
                {L.added(shortDate(it.createdAt))}
                {it.ownerName ? `, ${it.ownerName}` : ""}
              </p>
              <Snippet text={it.snippet} title={it.title} />
            </div>
            <span role="cell" className="hidden text-[13.5px] text-night-800 lg:block">{it.eventContext ?? "—"}</span>
            <span role="cell" className="hidden text-[13.5px] tabular-nums text-night-800 lg:block">{formatDuration(it.duration)}</span>
            <span role="cell" className="hidden text-[13.5px] tabular-nums text-night-800 lg:block">{it.chapterCount || "—"}</span>
            <span role="cell" className="col-start-2 flex flex-wrap items-center gap-3 lg:col-start-auto">
              <SermonStatusBadge status={it.status} />
              <span className="text-[12.5px] text-slate lg:hidden">
                {[it.eventContext, it.duration ? formatDuration(it.duration) : null, L.chapters(it.chapterCount)].filter(Boolean).join(", ")}
              </span>
            </span>
            <span role="cell" className="col-start-3 row-start-1 justify-self-end lg:col-start-auto lg:row-start-auto">
              <SermonActions item={it} canEdit={canEdit} onDelete={onDelete} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
