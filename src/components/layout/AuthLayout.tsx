import type { ReactNode } from "react";
import { BookMark, Logo } from "../brand/Logo";

/** Mise en page des écrans publics (connexion, inscription) : panneau d'identité + formulaire. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="relative hidden overflow-hidden bg-night-900 lg:flex lg:flex-col lg:justify-between lg:p-14">
        <Logo tone="light" size="md" />
        <div className="relative z-10 max-w-md">
          <p className="font-serif text-[40px] font-light leading-[1.15] tracking-[-0.015em] text-paper">
            De l'enregistrement
            <br />
            au livret d'étude.
          </p>
          <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-paper/60">
            Transcription fidèle, chapitres, références bibliques et PDF prêt à partager, à partir de vos
            enregistrements Zoom.
          </p>
        </div>
        <div className="pointer-events-none absolute -bottom-24 -right-28 opacity-[0.07]" aria-hidden="true">
          <BookMark size={520} tone="light" />
        </div>
        <p className="relative z-10 text-xs text-paper/40">Espace privé</p>
      </section>

      <section className="flex items-center justify-center px-6 py-14">
        <div className="w-full max-w-[400px]">
          <div className="mb-10 lg:hidden">
            <Logo tone="dark" size="md" />
          </div>
          {children}
        </div>
      </section>
    </div>
  );
}
