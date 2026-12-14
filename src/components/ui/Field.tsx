import { forwardRef, useId, type InputHTMLAttributes } from "react";

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
  /** Affiche « (obligatoire) » après le libellé. */
  markRequired?: boolean;
}

/** Champ de formulaire accessible : libellé associé, aide et erreur annoncées. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, hint, error, id, className = "", markRequired, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[13px] font-medium text-night-800">
        {label}
        {markRequired ? <span className="text-slate"> (obligatoire)</span> : null}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={
          "h-11 rounded-[var(--radius-control)] border bg-white px-3.5 text-[15px] text-night-900 " +
          "placeholder:text-slate-light transition-colors focus:outline-none focus:ring-2 focus:ring-gold/40 " +
          (error ? "border-danger focus:border-danger " : "border-mist focus:border-gold ") +
          className
        }
        {...rest}
      />
      {error ? (
        <p id={`${inputId}-error`} className="text-[13px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-[13px] text-slate">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
