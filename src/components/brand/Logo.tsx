interface LogoProps {
  /** "light" sur fond bleu nuit, "dark" sur fond clair. */
  tone?: "light" | "dark";
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
}

const SIZES = { sm: 26, md: 32, lg: 44 };
const TEXT = { sm: "text-[17px]", md: "text-xl", lg: "text-[28px]" };

/** Livre ouvert avec son signet doré, suivi du logotype en Literata. */
export function BookMark({ size = 32, tone = "light" }: { size?: number; tone?: "light" | "dark" }) {
  const stroke = tone === "light" ? "#f6f5f1" : "#111d36";
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path
        d="M16 10.5c-2.6-1.7-5.6-2.3-9-2v13c3.4-.3 6.4.3 9 2 2.6-1.7 5.6-2.3 9-2v-13c-3.4-.3-6.4.3-9 2Z"
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M16 10.5v13" stroke={stroke} strokeWidth="1.5" />
      <path d="M19.5 9.2v7.3l1.6-1.3 1.6 1.3V8.9" fill="#d2b783" />
    </svg>
  );
}

export function Logo({ tone = "light", size = "md", showWordmark = true }: LogoProps) {
  const color = tone === "light" ? "text-paper" : "text-night-900";
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="SermonNotes">
      <BookMark size={SIZES[size]} tone={tone} />
      {showWordmark && (
        <span className={`font-serif ${TEXT[size]} ${color} leading-none tracking-[-0.01em]`}>
          <span className="font-semibold">Sermon</span>
          <span className="font-normal opacity-85">Notes</span>
        </span>
      )}
    </span>
  );
}
