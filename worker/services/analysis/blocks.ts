// Découpage de la transcription en blocs (~12 minutes) pour l'analyse : assez courts pour
// rester précis, assez longs pour garder le fil d'une argumentation.

export interface TimedSegment {
  start: number;
  end: number;
  text: string;
}

export interface BlockPlan {
  blockIndex: number;
  start: number;
  end: number;
  /** Positions (ordre chronologique) des passages compris dans le bloc. */
  firstSegment: number;
  lastSegment: number;
}

export const BLOCK_TARGET_SECONDS = 12 * 60;
export const BLOCK_MAX_CHARS = 16_000;

export function planBlocks(
  segments: TimedSegment[],
  targetSeconds = BLOCK_TARGET_SECONDS,
  maxChars = BLOCK_MAX_CHARS,
): BlockPlan[] {
  const blocks: BlockPlan[] = [];
  let first = 0;
  let chars = 0;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    chars += s.text.length + 12;
    const span = s.end - segments[first]!.start;
    const isLast = i === segments.length - 1;
    if (isLast || span >= targetSeconds || chars >= maxChars) {
      blocks.push({ blockIndex: blocks.length, start: segments[first]!.start, end: s.end, firstSegment: first, lastSegment: i });
      first = i + 1;
      chars = 0;
    }
  }
  // Un dernier bloc très court (< 3 min) est rattaché au précédent.
  if (blocks.length > 1) {
    const last = blocks[blocks.length - 1]!;
    if (last.end - last.start < 180) {
      const prev = blocks[blocks.length - 2]!;
      prev.end = last.end;
      prev.lastSegment = last.lastSegment;
      blocks.pop();
    }
  }
  return blocks;
}

/** « 1:02:05 » ou « 12:05 ». */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Empreinte stable de la transcription (pour savoir si une analyse est encore à jour). */
export async function transcriptHash(segments: TimedSegment[]): Promise<string> {
  const data = new TextEncoder().encode(segments.map((s) => `${s.start.toFixed(1)}|${s.text}`).join("\n"));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
