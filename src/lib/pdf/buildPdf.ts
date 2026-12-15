// Génération du PDF dans le navigateur (pdfmake). Le contenu vient du modèle de document commun
// (src/lib/document.ts) : le PDF montre exactement ce que montre l'aperçu.
import pdfmake from "pdfmake/build/pdfmake";
import type { Content, ContentTable, TDocumentDefinitions } from "pdfmake/interfaces";
import type { ContentBlock, DocChapter, DocumentModel } from "../document";
import { loadFontVfs, PDF_FONTS } from "./fonts";

// Couleurs de l'identité SermonNotes.
const NIGHT = "#111d36";
const NIGHT_700 = "#26385e";
const PAPER = "#f6f5f1";
const GOLD = "#b4935a";
const GOLD_LIGHT = "#d2b783";
const GOLD_SOFT = "#f6f0e4";
const MIST = "#e3e5ea";
const SLATE = "#5a6478";

const A4 = { w: 595.28, h: 841.89 };
const MARGIN_X = 68;

const BOOK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="64" height="64">
  <path d="M16 10.5c-2.6-1.7-5.6-2.3-9-2v13c3.4-.3 6.4.3 9 2 2.6-1.7 5.6-2.3 9-2v-13c-3.4-.3-6.4.3-9 2Z" fill="none" stroke="${PAPER}" stroke-width="1.1" stroke-linejoin="round"/>
  <path d="M16 10.5v13" stroke="${PAPER}" stroke-width="1.1"/>
  <path d="M19.5 9.2v7.3l1.6-1.3 1.6 1.3V8.9" fill="${GOLD_LIGHT}"/>
</svg>`;

export interface PdfResult {
  blob: Blob;
  pageCount: number;
}

// ── Éléments réutilisables ──────────────────────────────────────────────────────────────

const label = (text: string, margin: [number, number, number, number] = [0, 18, 0, 6]): Content => ({
  text,
  font: "PublicSans",
  bold: true,
  fontSize: 8.5,
  color: NIGHT_700,
  margin,
});

const bullets = (items: string[]): Content => ({
  ul: items.map((t) => ({ text: t, margin: [0, 0, 0, 3] })),
  markerColor: GOLD,
  margin: [4, 0, 0, 0],
});

/** Intitulé + liste, gardés ensemble sur la même page. */
const titled = (title: string, body: Content): Content => ({ stack: [label(title), body], unbreakable: true });

/** Encadré discret (fond doux, sans bordure lourde). */
function box(title: string, body: Content, fill = GOLD_SOFT): ContentTable {
  return {
    table: { widths: ["*"], body: [[{ stack: [label(title, [0, 0, 0, 6]), body], fillColor: fill }]] },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => 14,
      paddingRight: () => 14,
      paddingTop: () => 11,
      paddingBottom: () => 11,
    },
    margin: [0, 14, 0, 0],
    // Un encadré n'est jamais coupé entre deux pages (son titre resterait seul).
    unbreakable: true,
  };
}

/** Parole du prédicateur : filet doré à gauche, texte entre guillemets, minutage. */
function pastorQuote(text: string, time: string): ContentTable {
  return {
    table: {
      widths: ["*"],
      body: [[{ stack: [{ text: `« ${text} »`, fontSize: 11, lineHeight: 1.35 }, { text: `— ${time}`, font: "PublicSans", fontSize: 7.5, color: SLATE, margin: [0, 3, 0, 0] }] }]],
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: (i) => (i === 0 ? 1.6 : 0),
      vLineColor: () => GOLD,
      paddingLeft: () => 12,
      paddingRight: () => 0,
      paddingTop: () => 2,
      paddingBottom: () => 2,
    },
    margin: [0, 12, 0, 0],
    unbreakable: true,
  };
}

function blocks(content: ContentBlock[]): Content[] {
  return content.map((b): Content => {
    if (b.kind === "heading") {
      return {
        text: b.text,
        style: "h3",
        // Pas de sous-titre seul en bas de page.
        headlineLevel: 1,
        tocItem: true,
        tocStyle: { font: "PublicSans", fontSize: 9, color: SLATE },
        tocMargin: [18, 1, 0, 0],
        tocNumberStyle: { font: "PublicSans", fontSize: 9, color: SLATE },
      } as Content;
    }
    if (b.kind === "list") return { ...(bullets(b.items) as object), margin: [4, 2, 0, 6] } as Content;
    return { text: b.text, alignment: "justify", margin: [0, 0, 0, 7] };
  });
}

function chapter(ch: DocChapter): Content[] {
  const out: Content[] = [
    {
      columns: [
        { text: `Chapitre ${ch.number}`, font: "Literata", color: GOLD, fontSize: 11 },
        ch.timeRange ? { text: ch.timeRange, font: "PublicSans", fontSize: 8, color: SLATE, alignment: "right", margin: [0, 2, 0, 0] } : { text: "" },
      ],
      pageBreak: "before",
    },
    {
      text: ch.title,
      style: "h1",
      margin: [0, 4, 0, 0],
      tocItem: true,
      tocStyle: { font: "Literata", fontSize: 11.5, color: NIGHT },
      tocMargin: [0, 9, 0, 0],
      tocNumberStyle: { font: "Literata", fontSize: 11.5, color: NIGHT },
      outline: true,
    } as Content,
  ];
  if (ch.subtitle) out.push({ text: ch.subtitle, font: "Literata", italics: true, fontSize: 12, color: SLATE, margin: [0, 3, 0, 0] });
  out.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: 40, y2: 0, lineWidth: 1, lineColor: GOLD }], margin: [0, 14, 0, 14] });
  if (ch.summary) out.push({ text: ch.summary, fontSize: 11.5, lineHeight: 1.4, color: NIGHT_700, margin: [0, 0, 0, 12] });
  out.push(...blocks(ch.content));
  for (const q of ch.pastorQuotes) out.push(pastorQuote(q.text, q.time));
  if (ch.refs.length) {
    out.push(
      box(
        "Références bibliques",
        {
          stack: ch.refs.map((r) => ({
            stack: [
              { text: [{ text: r.reference, bold: true }, { text: `  (${r.kind})`, font: "PublicSans", fontSize: 8, color: SLATE }] },
              ...(r.spoken ? [{ text: `« ${r.spoken} »`, fontSize: 9.5, color: NIGHT_700, margin: [0, 1, 0, 0] as [number, number, number, number] }] : []),
            ],
            margin: [0, 0, 0, 5] as [number, number, number, number],
          })),
        },
        PAPER,
      ),
    );
  }
  if (ch.keyPoints.length) out.push(box("À retenir", bullets(ch.keyPoints)));
  if (ch.arguments.length) out.push(titled("Arguments présentés", bullets(ch.arguments)));
  if (ch.applications.length) out.push(titled("Applications pratiques", bullets(ch.applications)));
  return out;
}

// ── Document ────────────────────────────────────────────────────────────────────────────

export function documentDefinition(doc: DocumentModel, onPageCount: (n: number) => void): TDocumentDefinitions {
  const c = doc.cover;
  const coverMeta = [c.date, c.church].filter(Boolean).join(" — ");

  const cover: Content[] = [
    { svg: BOOK_SVG, width: 56, alignment: "center", margin: [0, 170, 0, 0] },
    ...(c.context ? [{ text: c.context, font: "PublicSans", fontSize: 9.5, color: GOLD_LIGHT, alignment: "center" as const, margin: [0, 30, 0, 0] as [number, number, number, number], characterSpacing: 0.6 }] : []),
    { text: c.title, font: "LiterataLight", fontSize: 30, lineHeight: 1.1, color: PAPER, alignment: "center", margin: [0, c.context ? 12 : 30, 0, 0] },
    ...(c.subtitle ? [{ text: c.subtitle, font: "Literata", fontSize: 13, color: "#c9ccd4", alignment: "center" as const, margin: [20, 12, 20, 0] as [number, number, number, number] }] : []),
    ...(c.verse ? [{ text: c.verse, font: "Literata", fontSize: 11.5, color: GOLD_LIGHT, alignment: "center" as const, margin: [0, 24, 0, 0] as [number, number, number, number] }] : []),
    {
      // Bloc auteur en bas de la couverture.
      stack: [
        { text: c.preacher, font: "Literata", fontSize: 13.5, color: PAPER, alignment: "center" },
        { text: coverMeta, font: "PublicSans", fontSize: 9, color: "#a9aebb", alignment: "center", margin: [0, 4, 0, 0] },
      ],
      absolutePosition: { x: MARGIN_X, y: A4.h - 150 },
    },
  ];

  const toc: Content[] = [
    { text: "Sommaire", style: "h1", pageBreak: "before" },
    { canvas: [{ type: "line", x1: 0, y1: 0, x2: 40, y2: 0, lineWidth: 1, lineColor: GOLD }], margin: [0, 12, 0, 18] },
    { toc: { numberStyle: { font: "Literata" }, textStyle: { font: "Literata" } } } as Content,
    {
      text:
        "Ce livret a été préparé à partir de la transcription de l'enseignement. Les résumés et les pistes de réflexion ont été rédigés avec l'aide d'une intelligence artificielle et relus ; les paroles du prédicateur sont citées entre guillemets, mot pour mot, avec leur moment dans l'enregistrement.",
      font: "PublicSans",
      fontSize: 8,
      color: SLATE,
      lineHeight: 1.35,
      margin: [0, 36, 0, 0],
    },
  ];

  const body: Content[] = [];
  const tocH1 = (text: string, extra: object = {}) =>
    ({
      text,
      style: "h1",
      tocItem: true,
      tocStyle: { font: "Literata", fontSize: 11.5, color: NIGHT },
      tocMargin: [0, 9, 0, 0],
      tocNumberStyle: { font: "Literata", fontSize: 11.5, color: NIGHT },
      outline: true,
      pageBreak: "before",
      ...extra,
    }) as Content;

  if (doc.introduction) {
    const i = doc.introduction;
    body.push(tocH1("Introduction"));
    body.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: 40, y2: 0, lineWidth: 1, lineColor: GOLD }], margin: [0, 12, 0, 6] });
    if (i.centralTheme || i.objective) {
      body.push(
        box("En bref", {
          stack: [
            ...(i.centralTheme ? [{ text: [{ text: "Thème central : ", bold: true }, i.centralTheme] }] : []),
            ...(i.objective ? [{ text: [{ text: "Objectif : ", bold: true }, i.objective], margin: [0, 4, 0, 0] as [number, number, number, number] }] : []),
          ],
        }),
      );
    }
    if (i.text) body.push({ text: i.text, alignment: "justify", margin: [0, 16, 0, 0] });
  }

  for (const ch of doc.chapters) body.push(...chapter(ch));

  if (doc.conclusion) {
    const k = doc.conclusion;
    body.push(tocH1("Conclusion"));
    body.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: 40, y2: 0, lineWidth: 1, lineColor: GOLD }], margin: [0, 12, 0, 12] });
    if (k.synthesis) body.push({ text: k.synthesis, alignment: "justify" });
    if (k.exhortations.length) body.push(titled("Principales exhortations", bullets(k.exhortations)));
    if (k.lessons.length) body.push(box("Leçons à retenir", bullets(k.lessons)));
    if (k.reflectionQuestions.length) {
      body.push(titled("Questions de réflexion", { ol: k.reflectionQuestions.map((q) => ({ text: q, margin: [0, 0, 0, 4] as [number, number, number, number] })), markerColor: GOLD, margin: [4, 0, 0, 0] }));
    }
    if (k.applications.length) body.push(titled("Applications pratiques", bullets(k.applications)));
    if (k.notes) {
      body.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: A4.w - 2 * MARGIN_X, y2: 0, lineWidth: 0.5, lineColor: MIST }], margin: [0, 22, 0, 14] });
      body.push({ text: k.notes, fontSize: 11.5, lineHeight: 1.4 });
    }
  }

  if (doc.transcript) {
    body.push(tocH1("Annexe : transcription intégrale"));
    body.push({
      text: "Transcription complète, sans résumé ni suppression, avec le moment de chaque passage dans l'enregistrement.",
      font: "PublicSans",
      fontSize: 8,
      color: SLATE,
      margin: [0, 6, 0, 14],
    });
    body.push({
      table: {
        widths: [34, "*"],
        body: doc.transcript.map((t) => [
          { text: t.time, font: "PublicSans", fontSize: 7.5, color: SLATE, margin: [0, 1.5, 0, 0] },
          { text: t.text, fontSize: 9.5, lineHeight: 1.3 },
        ]),
      },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 6, paddingTop: () => 2, paddingBottom: () => 4 },
    });
  }

  let pages = 0;
  return {
    pageSize: "A4",
    pageMargins: [MARGIN_X, 78, MARGIN_X, 76],
    info: { title: c.title, author: c.preacher, subject: c.subtitle ?? c.title, creator: "SermonNotes", producer: "SermonNotes" },
    defaultStyle: { font: "Literata", fontSize: 10.5, lineHeight: 1.45, color: NIGHT },
    styles: {
      h1: { font: "Literata", bold: true, fontSize: 21, lineHeight: 1.15, color: NIGHT },
      h3: { font: "Literata", bold: true, fontSize: 12.5, color: NIGHT, margin: [0, 10, 0, 4] },
    },
    // Couverture pleine page bleu nuit, filets dorés.
    background: (currentPage) =>
      currentPage === 1
        ? ({
            canvas: [
              { type: "rect", x: 0, y: 0, w: A4.w, h: A4.h, color: NIGHT },
              { type: "line", x1: MARGIN_X, y1: 58, x2: A4.w - MARGIN_X, y2: 58, lineWidth: 0.6, lineColor: GOLD },
              { type: "line", x1: MARGIN_X, y1: A4.h - 58, x2: A4.w - MARGIN_X, y2: A4.h - 58, lineWidth: 0.6, lineColor: GOLD },
            ],
          } as Content)
        : null,
    // En-tête courant (à partir des pages de contenu) et numérotation à partir du sommaire.
    header: (currentPage) =>
      currentPage > 2
        ? {
            columns: [
              { text: c.title, font: "Literata", italics: true, fontSize: 8, color: SLATE },
              { text: c.preacher, font: "PublicSans", fontSize: 7.5, color: SLATE, alignment: "right" },
            ],
            margin: [MARGIN_X, 36, MARGIN_X, 0],
          }
        : null,
    footer: (currentPage, pageCount) => {
      if (pageCount !== pages) {
        pages = pageCount;
        onPageCount(pageCount);
      }
      return currentPage > 1
        ? { text: String(currentPage), font: "Literata", fontSize: 9, color: SLATE, alignment: "center", margin: [0, 34, 0, 0] }
        : null;
    },
    content: [...cover, ...toc, ...body],
    // Un sous-titre (headlineLevel) ne reste jamais seul en bas de page : il passe à la page suivante.
    pageBreakBefore: (node, nodeQueries) => {
      const n = node as { headlineLevel?: number; startPosition: { top: number } };
      const following = (nodeQueries as { getFollowingNodesOnPage?: () => unknown[] }).getFollowingNodesOnPage?.() ?? [];
      return n.headlineLevel === 1 && following.length === 0 && n.startPosition.top > A4.h - 180;
    },
  };
}

/**
 * Typographie : les polices intégrées ne contiennent ni l'espace fine insécable ni les emoji
 * (ils s'afficheraient en carrés vides). On les remplace ou on les retire, sans toucher aux mots.
 */
export function pdfSafeText(s: string): string {
  return s
    .replace(/[\u202F\u2009\u200A\u2007]/g, "\u00A0")
    .replace(/[\u200B-\u200D\u2060\uFEFF\uFE0E\uFE0F]/g, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F900}-\u{1F9FF}]/gu, "")
    .replace(/[\u2018\u201B]/g, "\u2019");
}

function sanitize<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_k, v: unknown) => (typeof v === "string" ? pdfSafeText(v) : v)) as T;
}

export async function buildPdf(model: DocumentModel): Promise<PdfResult> {
  const doc = sanitize(model);
  const vfs = await loadFontVfs();
  pdfmake.addVirtualFileSystem(vfs);
  pdfmake.addFonts(PDF_FONTS);
  let pageCount = 0;
  const def = documentDefinition(doc, (n) => (pageCount = n));
  const blob = await pdfmake.createPdf(def).getBlob();
  return { blob, pageCount };
}

/** Nom de fichier sûr : « 2026-12-13 Demeurer en Christ.pdf ». */
export function pdfFileName(title: string, isoDate: string, withTranscript: boolean): string {
  const clean = title
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${isoDate} ${clean || "Enseignement"}${withTranscript ? " avec transcription" : ""}.pdf`;
}
