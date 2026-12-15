// Traitement du signal, en JavaScript pur (testable hors navigateur).
// Whisper attend de l'audio mono 16 kHz : on réduit les canaux, on rééchantillonne,
// on cherche un silence pour couper, puis on encode en WAV 16 bits.

export const TARGET_RATE = 16_000;

/** Moyenne des canaux (planaires) → mono. */
export function downmix(planes: Float32Array[]): Float32Array {
  if (planes.length === 1) return planes[0]!;
  const n = planes[0]!.length;
  const out = new Float32Array(n);
  for (const p of planes) for (let i = 0; i < n; i++) out[i]! += p[i]! / planes.length;
  return out;
}

/** Demi-largeur du filtre, en passages par zéro du sinus cardinal (qualité ≈ 80 dB de réjection). */
const SINC_ZEROS = 16;
/** Points de la table du filtre par échantillon d'entrée (interpolation linéaire entre deux). */
const TABLE_RES = 512;
const kernelCache = new Map<string, { table: Float32Array; half: number; scale: number }>();

/** Fenêtre de Blackman. */
const blackman = (x: number) => 0.42 + 0.5 * Math.cos(Math.PI * x) + 0.08 * Math.cos(2 * Math.PI * x);

function kernel(fromRate: number, toRate: number) {
  const key = `${fromRate}>${toRate}`;
  const hit = kernelCache.get(key);
  if (hit) return hit;
  // Coupure à 90 % de la nouvelle fréquence de Nyquist : la voix (jusqu'à 7 kHz) passe, ce qui
  // dépasserait 8 kHz est supprimé au lieu d'être replié sur les fréquences de la parole.
  const scale = Math.min(1, toRate / fromRate) * 0.9;
  const half = Math.ceil(SINC_ZEROS / scale); // en échantillons d'entrée
  const table = new Float32Array(half * TABLE_RES + 2);
  for (let i = 0; i < table.length; i++) {
    const x = i / TABLE_RES; // distance en échantillons d'entrée
    const t = x * scale;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    table[i] = x >= half ? 0 : sinc * blackman(x / half);
  }
  const k = { table, half, scale };
  kernelCache.set(key, k);
  return k;
}

/**
 * Rééchantillonnage vers `toRate` par sinus cardinal fenêtré (filtre passe-bas de qualité, sans
 * repliement). Whisper attend du 16 kHz : un filtrage grossier replie les aigus (« s », « ch »,
 * « f ») sur les fréquences de la voix et dégrade la reconnaissance des mots.
 */
export function resample(input: Float32Array, fromRate: number, toRate = TARGET_RATE): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const { table, half } = kernel(fromRate, toRate);
  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  const last = input.length - 1;
  for (let i = 0; i < outLen; i++) {
    const center = i * ratio;
    const lo = Math.max(0, Math.ceil(center - half));
    const hi = Math.min(last, Math.floor(center + half));
    let acc = 0;
    let wsum = 0;
    for (let j = lo; j <= hi; j++) {
      const pos = Math.abs(j - center) * TABLE_RES;
      const k = pos | 0;
      const w = table[k]! + (table[k + 1]! - table[k]!) * (pos - k);
      acc += input[j]! * w;
      wsum += w;
    }
    // Normalisation : gain unitaire même au bord du morceau.
    out[i] = wsum !== 0 ? acc / wsum : 0;
  }
  return out;
}

export function rms(samples: Float32Array, from = 0, to = samples.length): number {
  let sum = 0;
  const n = Math.max(1, to - from);
  for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / n);
}

/** En dessous de ce niveau (≈ −50 dBFS), le passage est considéré comme silencieux. */
export const SILENCE_RMS = 0.0032;

/** Vrai si aucune fenêtre de 0,5 s ne dépasse le seuil de silence : inutile d'appeler Whisper. */
export function isSilent(samples: Float32Array, rate = TARGET_RATE): boolean {
  const win = Math.floor(rate / 2);
  for (let i = 0; i < samples.length; i += win) {
    if (rms(samples, i, Math.min(samples.length, i + win)) > SILENCE_RMS) return false;
  }
  return true;
}

/**
 * Cherche le moment le plus calme entre `from` et `to` (indices d'échantillons), par fenêtres de
 * 50 ms, pour couper entre deux mots plutôt qu'au milieu. En cas d'égalité, préfère le plus
 * proche du centre de la zone.
 */
export function findCutPoint(samples: Float32Array, from: number, to: number, rate = TARGET_RATE): number {
  const win = Math.floor(rate * 0.05);
  const start = Math.max(0, from);
  const end = Math.min(samples.length - win, to);
  if (end <= start) return Math.min(samples.length, Math.max(0, to));
  const center = (start + end) / 2;
  let best = start;
  let bestScore = Infinity;
  for (let i = start; i <= end; i += win) {
    const energy = rms(samples, i, i + win);
    const score = energy * (1 + (0.15 * Math.abs(i - center)) / (end - start + 1));
    if (score < bestScore) {
      bestScore = score;
      best = i + Math.floor(win / 2);
    }
  }
  return best;
}

/** WAV PCM 16 bits mono. */
export function encodeWav(samples: Float32Array, rate = TARGET_RATE): Uint8Array {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + dataBytes, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true); // taille du bloc fmt
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); // octets par seconde
  v.setUint16(32, 2, true); // alignement
  v.setUint16(34, 16, true); // bits par échantillon
  str(36, "data");
  v.setUint32(40, dataBytes, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}
