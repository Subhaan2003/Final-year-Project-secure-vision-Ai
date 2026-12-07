import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

type Tone = "error" | "success" | "info" | "warning";

// Tone is shown by icon + tinted border; text stays in AA-contrast ink.
const tones: Record<Tone, { box: string; icon: string; Icon: typeof Info }> = {
  error: { box: "border-danger/60 bg-danger/10", icon: "text-danger", Icon: CircleAlert },
  success: { box: "border-success/60 bg-success/10", icon: "text-success", Icon: CircleCheck },
  info: { box: "border-link/50 bg-accent/10", icon: "text-link", Icon: Info },
  warning: { box: "border-warning/60 bg-warning/10", icon: "text-warning", Icon: TriangleAlert },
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
      className={`flex gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-sm text-ink ${box} ${className}`}
    >
      <Icon className={`mt-0.5 size-4 shrink-0 ${icon}`} aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-1" : ""}>{children}</div>}
      </div>
    </div>
  );
}
