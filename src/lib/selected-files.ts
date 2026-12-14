// Garde en mémoire (dans l'onglet uniquement) le fichier choisi à la création, pour que la
// transcription (phase 3) puisse démarrer sans le resélectionner. Après un rechargement de la
// page, l'utilisateur resélectionne le fichier ; l'empreinte vérifie que c'est le bon.
const files = new Map<string, File>();

export function rememberSelectedFile(sermonId: string, file: File) {
  files.set(sermonId, file);
}

export function getSelectedFile(sermonId: string): File | undefined {
  return files.get(sermonId);
}

export function forgetSelectedFile(sermonId: string) {
  files.delete(sermonId);
}
