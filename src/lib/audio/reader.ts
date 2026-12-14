// Lecture de l'audio d'un fichier local par tranches de temps, sans le charger entièrement :
// mediabunny lit le conteneur (MP4, M4A, MP3, WAV) et décode via WebCodecs.
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, type InputAudioTrack } from "mediabunny";
import { downmix, resample, TARGET_RATE } from "./dsp";

export class AudioReadError extends Error {}

export class AudioReader {
  private constructor(
    private readonly input: Input,
    private readonly track: InputAudioTrack,
    private readonly sink: AudioSampleSink,
    readonly duration: number,
  ) {}

  static async open(file: File): Promise<AudioReader> {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    let track: InputAudioTrack | null;
    try {
      track = await input.getPrimaryAudioTrack();
    } catch {
      throw new AudioReadError("Impossible de lire ce fichier. Il est peut-être endommagé.");
    }
    if (!track) throw new AudioReadError("Ce fichier ne contient pas de piste audio.");
    if (!(await track.canDecode())) {
      throw new AudioReadError(
        "Ce navigateur ne sait pas décoder l'audio de ce fichier. Utilisez Google Chrome ou Microsoft Edge à jour.",
      );
    }
    const duration = await track.computeDuration();
    return new AudioReader(input, track, new AudioSampleSink(track), duration);
  }

  /** Renvoie l'audio mono 16 kHz entre `start` et `end` (secondes). */
  async read(start: number, end: number): Promise<Float32Array> {
    const parts: Float32Array[] = [];
    let total = 0;
    let rate = this.track.sampleRate || TARGET_RATE;
    for await (const sample of this.sink.samples(start, end)) {
      try {
        rate = sample.sampleRate;
        // Ne garder que la partie du bloc décodé comprise dans [start, end).
        const first = Math.max(0, Math.round((start - sample.timestamp) * rate));
        const last = Math.min(sample.numberOfFrames, Math.round((end - sample.timestamp) * rate));
        if (last <= first) continue;
        const planes: Float32Array[] = [];
        for (let ch = 0; ch < sample.numberOfChannels; ch++) {
          const plane = new Float32Array(last - first);
          sample.copyTo(plane, { planeIndex: ch, format: "f32-planar", frameOffset: first, frameCount: last - first });
          planes.push(plane);
        }
        const mono = downmix(planes);
        parts.push(mono);
        total += mono.length;
      } finally {
        sample.close();
      }
    }
    const joined = new Float32Array(total);
    let o = 0;
    for (const p of parts) {
      joined.set(p, o);
      o += p.length;
    }
    return resample(joined, rate, TARGET_RATE);
  }

  dispose() {
    this.input.dispose();
  }
}
