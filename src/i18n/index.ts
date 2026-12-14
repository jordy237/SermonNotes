import { fr, type Messages } from "./fr";

// Architecture prête pour d'autres langues : il suffit d'ajouter une entrée ici.
const dictionaries: Record<string, Messages> = { fr };

export type Locale = keyof typeof dictionaries;
export const DEFAULT_LOCALE: Locale = "fr";

let current: Messages = dictionaries[DEFAULT_LOCALE]!;

export function setLocale(locale: string) {
  current = dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE]!;
  document.documentElement.lang = locale in dictionaries ? locale : DEFAULT_LOCALE;
}

/** Accès typé aux messages : t().dashboard.title */
export function t(): Messages {
  return current;
}
