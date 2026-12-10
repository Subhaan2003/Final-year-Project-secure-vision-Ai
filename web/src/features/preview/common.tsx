import {
  Ban,
  CircleCheck,
  CircleDot,
  CircleX,
  Clock,
  Flame,
  FlaskConical,
  Hourglass,
  Pentagon,
  PersonStanding,
  Search,
  Spline,
  TriangleAlert,
  VenetianMask,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { ToneBadge, type Tone } from "@/components/ui/status-badge";
import {
  EVENT_LABELS,
  type EventType,
  type HealthState,
  type IncidentStatus,
  type PipelineStatus,
  type ReviewStatus,
  type Severity,
  type ZoneKind,
} from "@/lib/api/preview-types";

/**
 * "Preview – planned for Sprint X" plus a demo-data note: shown on every
 * prototype page so nobody mistakes a clickable preview (demo data kept in
 * the browser) for a finished feature.
 */
export function PreviewLabel({ sprint }: { sprint: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="inline-flex items-center gap-1.5 rounded-full border border-accent/50 bg-accent/10 px-2.5 py-1 text-xs font-medium text-text">
        <FlaskConical className="size-3.5 text-accent" aria-hidden="true" />
        Preview – planned for Sprint {sprint}
      </p>
      <p className="text-xs text-text-muted">Demo data – not connected to the backend yet</p>
    </div>
  );
}

/** Page header for a preview page: the preview label above the usual title row. */
export function PreviewHeader({
  sprint,
  title,
  description,
  actions,
}: {
  sprint: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6">
      <PreviewLabel sprint={sprint} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-text">{title}</h1>
          {description && <p className="mt-1 text-sm text-text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export const EVENT_ICONS: Record<EventType, LucideIcon> = {
  person: PersonStanding,
  zone_entry: Pentagon,
  line_crossing: Spline,
  loitering: Hourglass,
  face_obscured: VenetianMask,
  fire_smoke: Flame,
};

/** Short names for filters, charts and tables. */
export const EVENT_SHORT: Record<EventType, string> = {
  person: "Person",
  zone_entry: "Zone entry",
  line_crossing: "Line crossing",
  loitering: "Loitering",
  face_obscured: "Face obscured",
  fire_smoke: "Fire or smoke",
};

/** Event type: neutral chip with an icon (identity, not status, so no colour). */
export function EventTypeLabel({ type, short = false }: { type: EventType; short?: boolean }) {
  const Icon = EVENT_ICONS[type];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-text">
      <Icon className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      {short ? EVENT_SHORT[type] : EVENT_LABELS[type]}
    </span>
  );
}

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  unreviewed: "Needs review",
  confirmed: "Confirmed",
  false_alarm: "False alarm",
};

const review: Record<ReviewStatus, [Tone, LucideIcon]> = {
  unreviewed: ["warning", Clock],
  confirmed: ["success", CircleCheck],
  false_alarm: ["neutral", Ban],
};

/** SA-07 / FS-07 wording: "false positive" for person-type detections, "false alarm" for fire. */
export function falseLabel(type: EventType): string {
  return type === "fire_smoke" ? "False alarm" : "False positive";
}

export function ReviewBadge({ status, type }: { status: ReviewStatus; type?: EventType }) {
  const [tone, Icon] = review[status];
  const label = status === "false_alarm" && type ? falseLabel(type) : REVIEW_LABEL[status];
  return <ToneBadge tone={tone} Icon={Icon} label={label} />;
}

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  open: "Open",
  under_review: "Under review",
  closed: "Closed",
};

const incidentStatus: Record<IncidentStatus, [Tone, LucideIcon]> = {
  open: ["accent", CircleDot],
  under_review: ["warning", Search],
  closed: ["neutral", CircleCheck],
};

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const [tone, Icon] = incidentStatus[status];
  return <ToneBadge tone={tone} Icon={Icon} label={INCIDENT_STATUS_LABEL[status]} />;
}

export const SEVERITY_LABEL: Record<Severity, string> = { low: "Low", medium: "Medium", critical: "Critical" };

const severity: Record<Severity, Tone> = { low: "neutral", medium: "warning", critical: "danger" };

export function SeverityBadge({ value }: { value: Severity }) {
  return <ToneBadge tone={severity[value]} Icon={TriangleAlert} label={SEVERITY_LABEL[value]} />;
}

const pipeline: Record<PipelineStatus, [Tone, LucideIcon, string]> = {
  running: ["success", CircleCheck, "Running"],
  stopped: ["neutral", CircleDot, "Stopped"],
  error: ["danger", CircleX, "Error"],
};

export function PipelineBadge({ status }: { status: PipelineStatus }) {
  const [tone, Icon, label] = pipeline[status];
  return <ToneBadge tone={tone} Icon={Icon} label={label} />;
}

const health: Record<HealthState, [Tone, LucideIcon, string]> = {
  healthy: ["success", CircleCheck, "Healthy"],
  degraded: ["warning", TriangleAlert, "Degraded"],
  down: ["danger", CircleX, "Down"],
};

export function HealthBadge({ state }: { state: HealthState }) {
  const [tone, Icon, label] = health[state];
  return <ToneBadge tone={tone} Icon={Icon} label={label} />;
}

export const ZONE_KIND_LABEL: Record<ZoneKind, string> = {
  restricted: "Restricted zone",
  line: "Boundary line",
  loitering: "Loitering zone",
  exclusion: "Exclusion area",
};

export const ZONE_KIND_HELP: Record<ZoneKind, string> = {
  restricted: "Raises a potential unauthorized entry when a tracked person enters it.",
  line: "Raises an event when a tracked person crosses it in the chosen direction.",
  loitering: "Raises potential loitering when a person stays more than 60 seconds (5-second occlusion tolerance).",
  exclusion: "The AI ignores movement here, for example a busy road or a swaying tree.",
};

/** "94%" — confidence is a likelihood, never a certainty. */
export const percent = (value: number) => `${Math.round(value * 100)}%`;

/** 135 -> "2 min 15 s". */
export function duration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m} min${s ? ` ${s} s` : ""}` : `${s} s`;
}

/** Local date as YYYY-MM-DD (for date inputs and day buckets). */
export function isoDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Start and end (exclusive) of a local day as ISO strings. */
export function dayRange(day: string): { from: string; to: string } {
  const [y, m, d] = day.split("-").map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export const timeOfDay = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
