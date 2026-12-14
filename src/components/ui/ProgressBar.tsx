interface ProgressBarProps {
  value: number; // 0..100
  label: string;
  tone?: "night" | "gold" | "danger" | "warning";
}

const FILL = { night: "bg-night-700", gold: "bg-gold", danger: "bg-danger", warning: "bg-warning" };

export function ProgressBar({ value, label, tone = "night" }: ProgressBarProps) {
  const v = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      className="h-1.5 w-full overflow-hidden rounded-full bg-mist"
    >
      <div className={`h-full rounded-full ${FILL[tone]} transition-[width] duration-500`} style={{ width: `${v}%` }} />
    </div>
  );
}
