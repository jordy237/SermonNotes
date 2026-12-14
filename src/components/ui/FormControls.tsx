import { forwardRef, useId, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const control =
  "w-full rounded-[var(--radius-control)] border bg-white px-3.5 text-[15px] text-night-900 " +
  "placeholder:text-slate-light transition-colors focus:outline-none focus:ring-2 focus:ring-gold/40 ";

function Wrapper({
  id,
  label,
  hint,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-night-800">
        {label}
        {required ? <span className="text-slate"> (obligatoire)</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-slate">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: ReactNode;
  error?: string;
}

export const TextAreaField = forwardRef<HTMLTextAreaElement, TextAreaFieldProps>(function TextAreaField(
  { label, hint, error, id, className = "", required, ...rest },
  ref,
) {
  const autoId = useId();
  const fid = id ?? autoId;
  return (
    <Wrapper id={fid} label={label} hint={hint} error={error} required={required}>
      <textarea
        ref={ref}
        id={fid}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-error` : hint ? `${fid}-hint` : undefined}
        className={`${control} py-2.5 leading-relaxed ${error ? "border-danger" : "border-mist focus:border-gold"} ${className}`}
        {...rest}
      />
    </Wrapper>
  );
});

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: ReactNode;
  error?: string;
  options: Array<{ value: string; label: string }>;
}

export function SelectField({ label, hint, error, id, options, className = "", required, ...rest }: SelectFieldProps) {
  const autoId = useId();
  const fid = id ?? autoId;
  return (
    <Wrapper id={fid} label={label} hint={hint} error={error} required={required}>
      <select
        id={fid}
        required={required}
        className={`${control} h-11 ${error ? "border-danger" : "border-mist focus:border-gold"} ${className}`}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Wrapper>
  );
}
