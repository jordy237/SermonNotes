// Champs de l'éditeur : texte, zone de texte qui s'agrandit, liste (un élément par ligne), minutage.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, CircleAlert, Loader2 } from "lucide-react";
import { parseTimeInput } from "../../../shared/editor";
import type { SaveStatus } from "../../lib/autosave";
import { formatTimestamp } from "../../lib/format";

const control =
  "w-full rounded-[var(--radius-control)] border border-mist bg-white px-3.5 text-[15px] text-night-900 placeholder:text-slate-light " +
  "transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40";

function Label({ id, label, hint, children }: { id: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-night-800">
        {label}
      </label>
      {children}
      {hint && <p className="text-[12.5px] leading-relaxed text-slate">{hint}</p>}
    </div>
  );
}

export function TextInput({ label, value, onChange, hint, placeholder, maxLength, serif }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  placeholder?: string;
  maxLength?: number;
  serif?: boolean;
}) {
  const id = useId();
  return (
    <Label id={id} label={label} hint={hint}>
      <input id={id} className={`${control} h-11 ${serif ? "font-serif text-[17px]" : ""}`} value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
    </Label>
  );
}

/** Zone de texte qui s'adapte à son contenu. */
export function AutoTextarea({ value, onChange, className = "", minRows = 3, ...rest }: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  minRows?: number;
  id?: string;
  placeholder?: string;
  maxLength?: number;
  "aria-label"?: string;
  onBlur?: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${control} resize-none py-2.5 leading-relaxed ${className}`}
      {...rest}
    />
  );
}

export function TextArea({ label, value, onChange, hint, minRows, maxLength, placeholder }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  minRows?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Label id={id} label={label} hint={hint}>
      <AutoTextarea id={id} value={value} onChange={onChange} minRows={minRows} maxLength={maxLength} placeholder={placeholder} />
    </Label>
  );
}

/** Liste éditée sous forme de lignes : une ligne = un élément. Remonter le composant (key) pour le réinitialiser. */
export function ListArea({ label, items, onChange, hint, placeholder }: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  hint?: ReactNode;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState(() => items.join("\n"));
  return (
    <Label id={id} label={label} hint={hint ?? "Un élément par ligne."}>
      <AutoTextarea
        id={id}
        value={text}
        minRows={2}
        placeholder={placeholder}
        onChange={(v) => {
          setText(v);
          onChange(v.split("\n").map((l) => l.trim()).filter(Boolean));
        }}
      />
    </Label>
  );
}

export function TimeInput({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const id = useId();
  const [text, setText] = useState(value == null ? "" : formatTimestamp(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setText(value == null ? "" : formatTimestamp(value)), [value]);
  return (
    <Label id={id} label={label}>
      <input
        id={id}
        className={`${control} h-11 w-32 tabular-nums ${invalid ? "border-danger" : ""}`}
        value={text}
        placeholder="0:00"
        aria-invalid={invalid || undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const t = parseTimeInput(text);
          if (text.trim() && t == null) {
            setInvalid(true);
            return;
          }
          setInvalid(false);
          if (t !== value) onChange(t);
        }}
      />
    </Label>
  );
}

export function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status.state === "idle") return null;
  if (status.state === "error") {
    return (
      <span role="alert" className="inline-flex items-center gap-1.5 text-sm text-danger">
        <CircleAlert size={15} aria-hidden="true" /> {status.message}
      </span>
    );
  }
  const saving = status.state === "saving" || status.state === "pending";
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-sm text-slate">
      {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} className="text-success" aria-hidden="true" />}
      {saving ? "Enregistrement…" : "Enregistré"}
    </span>
  );
}
