"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronsUp, MessageSquare, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { textLink } from "@/components/ui/link-styles";
import { LoadingState, SkeletonRows } from "@/components/ui/spinner";
import { eventsApi } from "@/lib/api/endpoints/events";
import { incidentsApi } from "@/lib/api/endpoints/incidents";
import { ApiError } from "@/lib/api/errors";
import { EVENT_LABELS, type Incident, type IncidentQuery, type IncidentStatus, type SecurityEvent, type Severity } from "@/lib/api/preview-types";
import { apiFieldErrors, errorMessage, formatDateTime } from "@/lib/format";
import {
  INCIDENT_STATUS_LABEL,
  IncidentStatusBadge,
  ReviewBadge,
  SEVERITY_LABEL,
  SeverityBadge,
  falseLabel,
  shortDate,
  timeOfDay,
} from "./common";
import { EvidenceDeleteDate, EvidenceThumb, SimulatedTag, useThumbLinks } from "./evidence";

type Period = "7" | "30" | "all";

function since(period: Period): string | undefined {
  if (period === "all") return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (Number(period) - 1));
  return d.toISOString();
}

/** IM-01..IM-06: incidents with status, severity and filters (left column). */
function IncidentList() {
  const pathname = usePathname();
  const [status, setStatus] = useState<IncidentStatus | "">("");
  const [severity, setSeverity] = useState<Severity | "">("");
  const [period, setPeriod] = useState<Period>("30");
  const query: IncidentQuery = { status: status || undefined, severity: severity || undefined, from: since(period) };
  const incidents = useQuery({ queryKey: ["incidents", query], queryFn: () => incidentsApi.list(query) });
  const open = incidents.data?.filter((i) => i.status !== "closed").length ?? 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus | "")}>
          <option value="">All</option>
          {(Object.keys(INCIDENT_STATUS_LABEL) as IncidentStatus[]).map((s) => (
            <option key={s} value={s}>
              {INCIDENT_STATUS_LABEL[s]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value as Severity | "")}>
          <option value="">All</option>
          {(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => (
            <option key={s} value={s}>
              {SEVERITY_LABEL[s]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Created" className="col-span-2" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="all">Any time</option>
        </SelectField>
      </div>
      <Card flush>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-medium">Incidents</h2>
          <span className="font-mono text-xs text-text-muted tabular-nums">{open} not closed</span>
        </div>
        {incidents.isPending && <SkeletonRows rows={3} />}
        {incidents.isError && (
          <Alert tone="error" className="m-4">
            {errorMessage(incidents.error)}
          </Alert>
        )}
        {incidents.data?.length === 0 && (
          <p className="p-6 text-center text-sm text-text-muted">
            No incidents match. Create one from an event that needs follow-up.
          </p>
        )}
        <ul className="divide-y divide-border">
          {incidents.data?.map((i) => {
            const active = pathname === `/homeowner/incidents/${i.id}`;
            return (
              <li key={i.id}>
                <Link
                  href={`/homeowner/incidents/${i.id}`}
                  aria-current={active ? "page" : undefined}
                  className={`relative block px-4 py-3 ${active ? "bg-surface-raised" : "hover:bg-surface-raised"}`}
                >
                  {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-primary" />}
                  <span className="font-mono text-xs text-text-muted">{i.id}</span>
                  <span className="mt-0.5 block font-medium text-text">{i.title}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-2">
                    <SeverityBadge value={i.severity} />
                    <IncidentStatusBadge status={i.status} />
                  </span>
                  <span className="mt-2 block text-xs text-text-muted">
                    {shortDate(i.created_at)} · {i.camera_name}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="text-xs text-text-muted">All incidents need a person to assess them.</p>
    </div>
  );
}

/** Incidents section: list beside details on wide screens, one at a time on small ones. */
export function IncidentsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const showingDetail = pathname !== "/homeowner/incidents";
  return (
    <>
      <PageHeader title="Incidents" description="Keep every follow-up organised and accountable." />
      <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className={showingDetail ? "hidden lg:block" : ""}>
          <IncidentList />
        </div>
        <div className={showingDetail ? "" : "hidden lg:block"}>{children}</div>
      </div>
    </>
  );
}

export function NoIncidentSelected() {
  return (
    <Card className="text-center text-sm text-text-muted">
      <p className="font-medium text-text">Choose an incident</p>
      <p className="mt-1">Its evidence, notes and history show here.</p>
    </Card>
  );
}

function ReasonForm({
  label,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const fieldError = apiFieldErrors(error).reason;
  return (
    <form
      noValidate
      className="mt-4 space-y-3 rounded-[var(--radius-button)] border border-border bg-surface-raised p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(reason);
      }}
    >
      {Boolean(error) && !fieldError && <Alert tone="error">{errorMessage(error)}</Alert>}
      <TextField label={label} value={reason} error={fieldError} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus />
      <div className="flex gap-2">
        <Button type="submit" loading={pending}>
          {submitLabel}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** When the linked snapshot or clip will be deleted, or that it already is. */
function EvidenceNote({ event, uploaded }: { event: SecurityEvent; uploaded: boolean }) {
  if (event.media.kind === "none") return null;
  if (event.media.evidence_id === null) {
    return <p className="text-xs text-text-muted">The evidence was deleted. The incident keeps its notes and history.</p>;
  }
  return uploaded ? <EvidenceDeleteDate event={event} /> : null;
}

/** IM-02, IM-03, IM-07, IM-08: status changes, escalation, reopen with a reason, notes, timeline. */
export function IncidentDetail() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const incident = useQuery({ queryKey: ["incidents", id], queryFn: () => incidentsApi.get(id) });
  const firstEvent = incident.data?.event_ids[0];
  const event = useQuery({
    queryKey: ["events", firstEvent],
    queryFn: () => eventsApi.get(firstEvent as string),
    enabled: Boolean(firstEvent),
  });
  const thumbs = useThumbLinks(event.data ? [event.data] : [], true);
  const [form, setForm] = useState<"none" | "escalate" | "reopen">("none");
  const [reopenTo, setReopenTo] = useState<IncidentStatus>("open");
  const [note, setNote] = useState("");

  const onSaved = (updated: Incident) => {
    queryClient.setQueryData(["incidents", id], updated);
    void queryClient.invalidateQueries({ queryKey: ["incidents"] });
    setForm("none");
  };
  const onRefused = (error: unknown) => {
    // The incident changed in the meantime (another tab): show how it is now.
    if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: ["incidents"] });
  };
  const status = useMutation({
    mutationFn: (v: { status: IncidentStatus; reason?: string }) => incidentsApi.setStatus(id, v.status, v.reason),
    onSuccess: onSaved,
    onError: onRefused,
  });
  const escalate = useMutation({
    mutationFn: (reason: string) => incidentsApi.escalate(id, reason),
    onSuccess: onSaved,
    onError: onRefused,
  });
  const addNote = useMutation({
    mutationFn: () => incidentsApi.addNote(id, note),
    onSuccess: (updated) => {
      onSaved(updated);
      setNote("");
    },
  });

  if (incident.isPending) return <LoadingState />;
  if (incident.isError) {
    const missing = incident.error instanceof ApiError && incident.error.status === 404;
    return <Alert tone="error" title={missing ? "Incident not found" : errorMessage(incident.error)} />;
  }
  const i = incident.data;
  const closed = i.status === "closed";
  const media = event.data?.media;
  const evidenceId = media && media.kind !== "none" ? media.evidence_id : null;
  const noteError = apiFieldErrors(addNote.error).text;

  return (
    <Card>
      <Link href="/homeowner/incidents" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline lg:hidden">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All incidents
      </Link>
      <p className="font-mono text-xs text-text-muted">{i.id}</p>
      <h2 className="mt-1 text-lg font-semibold text-text">{i.title}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <SeverityBadge value={i.severity} />
        <IncidentStatusBadge status={i.status} />
        <span className="text-xs text-text-muted">Created {formatDateTime(i.created_at)}</span>
      </div>

      {/* Actions */}
      <div className="mt-5 flex flex-wrap items-end gap-2 border-b border-border pb-5">
        {!closed ? (
          <>
            <SelectField
              label="Status"
              className="w-44"
              value={i.status}
              disabled={status.isPending}
              onChange={(e) => status.mutate({ status: e.target.value as IncidentStatus })}
            >
              {(Object.keys(INCIDENT_STATUS_LABEL) as IncidentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {INCIDENT_STATUS_LABEL[s]}
                </option>
              ))}
            </SelectField>
            <Button variant="secondary" disabled={i.severity === "critical"} onClick={() => setForm("escalate")}>
              <ChevronsUp className="size-4" aria-hidden="true" />
              Escalate
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={() => setForm("reopen")}>
            <RotateCcw className="size-4" aria-hidden="true" />
            Reopen
          </Button>
        )}
      </div>
      {status.isError && form === "none" && (
        <Alert tone="error" className="mt-4">
          {errorMessage(status.error)}
        </Alert>
      )}
      {form === "escalate" && (
        <ReasonForm
          label={`Why raise it to ${SEVERITY_LABEL[i.severity === "low" ? "medium" : "critical"]}?`}
          submitLabel="Escalate incident"
          pending={escalate.isPending}
          error={escalate.error}
          onSubmit={(reason) => escalate.mutate(reason)}
          onCancel={() => setForm("none")}
        />
      )}
      {form === "reopen" && (
        <div>
          <SelectField label="Reopen as" className="mt-4 w-44" value={reopenTo} onChange={(e) => setReopenTo(e.target.value as IncidentStatus)}>
            <option value="open">Open</option>
            <option value="under_review">Under review</option>
          </SelectField>
          <ReasonForm
            label="Why are you reopening it?"
            submitLabel="Reopen incident"
            pending={status.isPending}
            error={status.error}
            onSubmit={(reason) => status.mutate({ status: reopenTo, reason })}
            onCancel={() => setForm("none")}
          />
        </div>
      )}

      {/* Evidence */}
      <section className="border-b border-border py-5">
        <h3 className="mb-3 text-[15px] font-medium">Evidence</h3>
        {event.data ? (
          <div className="flex flex-wrap items-start gap-4">
            <span className="w-40 [&>span]:w-40">
              <EvidenceThumb
                event={event.data}
                link={evidenceId ? thumbs[evidenceId] : null}
              />
            </span>
            <div className="min-w-0 space-y-1 text-sm">
              <Link href={`/homeowner/events/${event.data.id}`} className={`${textLink} font-mono`}>
                {event.data.id}
              </Link>
              <p className="text-text">
                {EVENT_LABELS[event.data.type]} · {event.data.camera_name}
              </p>
              <p className="flex flex-wrap gap-2">
                <ReviewBadge status={event.data.review.status} type={event.data.type} />
                {event.data.simulated && <SimulatedTag />}
              </p>
              <p className="text-xs text-text-muted">
                {event.data.review.status === "false_alarm"
                  ? `The event was later marked as a ${falseLabel(event.data.type).toLowerCase()}. The incident and its history stay.`
                  : "An incident does not confirm a detection."}
              </p>
              <EvidenceNote event={event.data} uploaded={thumbs[evidenceId ?? ""] !== null} />
            </div>
          </div>
        ) : event.isError ? (
          <Alert tone="error">{errorMessage(event.error)}</Alert>
        ) : (
          <SkeletonRows rows={1} />
        )}
      </section>

      {/* Notes */}
      <section className="border-b border-border py-5">
        <h3 className="mb-3 text-[15px] font-medium">Notes</h3>
        <form
          noValidate
          className="flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addNote.mutate();
          }}
        >
          <TextField
            label="Add a note"
            className="min-w-0 flex-1 [&_label]:sr-only"
            placeholder="What did you find or do?"
            value={note}
            maxLength={1000}
            error={noteError}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button type="submit" variant="secondary" loading={addNote.isPending}>
            <MessageSquare className="size-4" aria-hidden="true" />
            Add note
          </Button>
        </form>
        {i.notes.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">No notes yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {i.notes.map((n) => (
              <li key={n.id} className="rounded-[var(--radius-button)] bg-surface-raised px-3 py-2 text-sm">
                <p className="text-text">{n.text}</p>
                <p className="mt-1 text-xs text-text-muted">
                  {n.by} · <span className="font-mono">{formatDateTime(n.at)}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Timeline */}
      <section className="pt-5">
        <h3 className="mb-3 text-[15px] font-medium">Activity timeline</h3>
        <ol className="space-y-4">
          {i.activity.map((a, n) => (
            <li key={n} className="grid grid-cols-[auto_4.5rem_1fr] gap-3 text-sm">
              <span aria-hidden="true" className={`mt-1.5 size-2 rounded-full ${n === 0 ? "bg-primary" : "bg-border-strong"}`} />
              <span className="font-mono text-xs text-text-muted tabular-nums" title={formatDateTime(a.at)}>
                {shortDate(a.at)} {timeOfDay(a.at)}
              </span>
              <span>
                <span className="block text-text">{a.text}</span>
                <span className="text-xs text-text-muted">{a.by}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </Card>
  );
}
