// Polices intégrées au PDF : Literata (texte, titres) et Public Sans (étiquettes), les mêmes que
// l'application. Fichiers auto-hébergés (aucun appel à un service externe), chargés à la demande.
import literata400 from "@fontsource/literata/files/literata-latin-400-normal.woff?url";
import literata400i from "@fontsource/literata/files/literata-latin-400-italic.woff?url";
import literata500 from "@fontsource/literata/files/literata-latin-500-normal.woff?url";
import literata500i from "@fontsource/literata/files/literata-latin-500-italic.woff?url";
import literata300 from "@fontsource/literata/files/literata-latin-300-normal.woff?url";
import sans400 from "@fontsource/public-sans/files/public-sans-latin-400-normal.woff?url";
import sans600 from "@fontsource/public-sans/files/public-sans-latin-600-normal.woff?url";

const FILES: Record<string, string> = {
  "Literata-400.woff": literata400,
  "Literata-400i.woff": literata400i,
  "Literata-500.woff": literata500,
  "Literata-500i.woff": literata500i,
  "Literata-300.woff": literata300,
  "PublicSans-400.woff": sans400,
  "PublicSans-600.woff": sans600,
};

/** Familles : « bold » = graisse moyenne (500) pour des titres élégants, pas lourds. */
export const PDF_FONTS = {
  Literata: { normal: "Literata-400.woff", bold: "Literata-500.woff", italics: "Literata-400i.woff", bolditalics: "Literata-500i.woff" },
  LiterataLight: { normal: "Literata-300.woff", bold: "Literata-400.woff", italics: "Literata-400i.woff", bolditalics: "Literata-400i.woff" },
  PublicSans: { normal: "PublicSans-400.woff", bold: "PublicSans-600.woff", italics: "PublicSans-400.woff", bolditalics: "PublicSans-600.woff" },
};

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

let cache: Promise<Record<string, string>> | null = null;

/** Système de fichiers virtuel pour pdfmake : nom de fichier → contenu en base64. */
export function loadFontVfs(): Promise<Record<string, string>> {
  cache ??= Promise.all(
    Object.entries(FILES).map(async ([name, url]) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Police introuvable : ${name}`);
      return [name, toBase64(await res.arrayBuffer())] as const;
    }),
  )
    .then((entries) => Object.fromEntries(entries))
    .catch((e: unknown) => {
      cache = null;
      throw e;
    });
  return cache;
}
