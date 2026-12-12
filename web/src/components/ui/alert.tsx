import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

type Tone = "error" | "success" | "info" | "warning";

// Tone is shown by a coloured icon and a soft tint; text stays in --color-text (AA in both themes).
const tones: Record<Tone, { box: string; icon: string; Icon: typeof Info }> = {
  error: { box: "border-danger/40 bg-danger/8", icon: "text-danger", Icon: CircleAlert },
  success: { box: "border-success/40 bg-success/8", icon: "text-success", Icon: CircleCheck },
  info: { box: "border-border bg-surface-raised", icon: "text-accent", Icon: Info },
  warning: { box: "border-warning/40 bg-warning/8", icon: "text-warning", Icon: TriangleAlert },
};

export function Alert({
  tone = "info",
  title,
  children,
  className = "",
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  const { box, icon, Icon } = tones[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`hover-lift flex gap-3 rounded-[var(--radius-button)] border px-4 py-3 text-sm text-text ${box} ${className}`}
    >
      <Icon className={`mt-0.5 size-[18px] shrink-0 ${icon}`} aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={title ? "mt-1 text-text-muted" : ""}>{children}</div>}
      </div>
    </div>
  );
}
