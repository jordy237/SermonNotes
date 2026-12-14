import { describe, expect, it } from "vitest";
import { downmix, encodeWav, findCutPoint, isSilent, resample, rms, bytesToBase64 } from "../src/lib/audio/dsp";

const tone = (seconds: number, rate: number, freq = 220, amp = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate));

describe("traitement audio", () => {
  it("réduit en mono par moyenne", () => {
    const m = downmix([Float32Array.from([1, 0]), Float32Array.from([0, 0])]);
    expect(Array.from(m)).toEqual([0.5, 0]);
  });

  it("rééchantillonne 48 kHz → 16 kHz en conservant durée et niveau", () => {
    const out = resample(tone(2, 48_000), 48_000);
    expect(out.length).toBe(32_000);
    expect(rms(out)).toBeGreaterThan(0.3); // ~0,354 pour une sinusoïde d'amplitude 0,5
    expect(resample(tone(1, 44_100), 44_100).length).toBe(16_000);
  });

  it("détecte un passage silencieux", () => {
    expect(isSilent(new Float32Array(16_000 * 5))).toBe(true);
    expect(isSilent(tone(5, 16_000, 220, 0.01))).toBe(false);
  });

  it("coupe dans le silence plutôt qu'au milieu de la parole", () => {
    const rate = 16_000;
    // 28 s de « parole », 0,6 s de silence à 28 s, puis encore de la parole.
    const s = tone(34, rate);
    s.fill(0, Math.round(28 * rate), Math.round(28.6 * rate));
    const cut = findCutPoint(s, 26 * rate, 34 * rate) / rate;
    expect(cut).toBeGreaterThanOrEqual(28);
    expect(cut).toBeLessThanOrEqual(28.6);
  });

  it("encode un WAV valide", () => {
    const wav = encodeWav(tone(1, 16_000));
    const txt = (a: number, b: number) => String.fromCharCode(...wav.subarray(a, b));
    expect(txt(0, 4)).toBe("RIFF");
    expect(txt(8, 12)).toBe("WAVE");
    expect(wav.length).toBe(44 + 32_000);
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(16_000);
    // Les WAV encodés en base64 commencent toujours par « UklGR » (= « RIFF »).
    expect(bytesToBase64(wav).startsWith("UklGR")).toBe(true);
  });
});
