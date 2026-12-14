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

/**
 * Rééchantillonnage vers `toRate`. Un filtre passe-bas (moyenne glissante sur la largeur du
 * rapport) évite le repliement, puis interpolation linéaire. Suffisant pour la parole.
 */
export function resample(input: Float32Array, fromRate: number, toRate = TARGET_RATE): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  let src = input;
  if (ratio > 1) {
    const w = Math.max(1, Math.round(ratio));
    if (w > 1) {
      src = new Float32Array(input.length);
      let acc = 0;
      for (let i = 0; i < input.length; i++) {
        acc += input[i]!;
        if (i >= w) acc -= input[i - w]!;
        src[i] = acc / Math.min(i + 1, w);
      }
    }
  }
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    // Centre de la fenêtre de moyenne pour ne pas décaler le signal dans le temps.
    const pos = i * ratio + (ratio > 1 ? (Math.round(ratio) - 1) / 2 : 0);
    const i0 = Math.min(Math.floor(pos), src.length - 1);
    const i1 = Math.min(i0 + 1, src.length - 1);
    const f = pos - i0;
    out[i] = src[i0]! * (1 - f) + src[i1]! * f;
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
