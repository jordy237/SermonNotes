// Analyse locale d'un fichier Zoom : rien n'est envoyé au serveur ici.
import { ACCEPTED_MEDIA, acceptedExtension, MAX_DURATION_SECONDS } from "../../shared/sermon";

export interface AnalyzedMedia {
  file: File;
  extension: string;
  mimeType: string;
  duration: number | null;
  fingerprint: string;
}

export class MediaError extends Error {}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** Vérifie la signature binaire : un fichier renommé en .mp3 n'est pas un MP3. */
export function sniffContainer(head: Uint8Array): "mp4" | "mp3" | "wav" | null {
  if (head.length >= 12 && ascii(head, 4, 8) === "ftyp") return "mp4";
  if (head.length >= 12 && ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WAVE") return "wav";
  if (head.length >= 3 && ascii(head, 0, 3) === "ID3") return "mp3";
  if (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0) return "mp3";
  return null;
}

const EXPECTED: Record<string, "mp4" | "mp3" | "wav"> = { mp4: "mp4", m4a: "mp4", mp3: "mp3", wav: "wav" };

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const SAMPLE = 4 * 1024 * 1024;

/**
 * Empreinte rapide : SHA-256 de la taille + des 4 premiers et 4 derniers Mo.
 * Lire un fichier de 2 Go en entier serait trop lent ; cette empreinte suffit pour
 * reconnaître le même enregistrement (doublon, resélection lors de la transcription).
 */
export async function quickFingerprint(file: File): Promise<string> {
  const head = await file.slice(0, SAMPLE).arrayBuffer();
  const tail = file.size > SAMPLE ? await file.slice(Math.max(SAMPLE, file.size - SAMPLE)).arrayBuffer() : new ArrayBuffer(0);
  const sizeBytes = new TextEncoder().encode(`${file.size}:`);
  const all = new Uint8Array(sizeBytes.length + head.byteLength + tail.byteLength);
  all.set(sizeBytes, 0);
  all.set(new Uint8Array(head), sizeBytes.length);
  all.set(new Uint8Array(tail), sizeBytes.length + head.byteLength);
  return bytesToHex(await crypto.subtle.digest("SHA-256", all));
}

/** Durée lue dans les métadonnées par le navigateur (sans décoder le fichier). */
export function readDuration(file: File, timeoutMs = 15_000): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    const done = (v: number | null) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      resolve(v);
    };
    const timer = window.setTimeout(() => done(null), timeoutMs);
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null);
    el.onerror = () => done(null);
    el.src = url;
  });
}

export async function analyzeMedia(file: File, maxFileMb: number): Promise<AnalyzedMedia> {
  const ext = acceptedExtension(file.name);
  if (!ext) throw new MediaError("Format non pris en charge. Choisissez un fichier MP4, M4A, MP3 ou WAV.");
  if (file.size === 0) throw new MediaError("Ce fichier est vide.");
  if (file.size > maxFileMb * 1024 * 1024) {
    throw new MediaError(`Ce fichier dépasse la taille maximale (${maxFileMb} Mo). Préférez le fichier audio M4A de Zoom.`);
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (sniffContainer(head) !== EXPECTED[ext]) {
    throw new MediaError(`Le contenu de ce fichier ne correspond pas à un ${ext.toUpperCase()}. Il est peut-être endommagé ou mal nommé.`);
  }
  const mimeType = file.type || ACCEPTED_MEDIA[ext]![0]!;
  const [duration, fingerprint] = await Promise.all([readDuration(file), quickFingerprint(file)]);
  if (duration !== null && duration > MAX_DURATION_SECONDS) {
    throw new MediaError("Cet enregistrement dépasse 8 heures. Découpez-le avant de l'importer.");
  }
  return { file, extension: ext, mimeType, duration, fingerprint };
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} Ko`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0).replace(".", ",")} Mo`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2).replace(".", ",")} Go`;
}
