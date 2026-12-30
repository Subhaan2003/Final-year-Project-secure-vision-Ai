"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck, FilePlus2, Ban } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { textLink } from "@/components/ui/link-styles";
import { LoadingState } from "@/components/ui/spinner";
import { eventsApi } from "@/lib/api/endpoints/events";
import { incidentsApi } from "@/lib/api/endpoints/incidents";
import { ApiError } from "@/lib/api/errors";
import {
  EVENT_LABELS,
  FALSE_ALARM_REASONS,
  type SecurityEvent,
  type Severity,
} from "@/lib/api/preview-types";
import { apiFieldErrors, errorMessage, formatDateTime } from "@/lib/format";
import { ReviewBadge, SEVERITY_LABEL, duration, falseLabel, percent } from "./common";
import { EventEvidence, SimulatedTag } from "./evidence";
import { zonesQuery } from "./queries";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-text">{children}</dd>
    </div>
  );
}

const textareaClass =
  "block min-h-20 w-full rounded-[var(--radius-control)] border border-border-input bg-surface-raised px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-focus-ring focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring";

/** SA-07 / FS-07: confirm, or mark as a false positive / false alarm with a reason. */
function ReviewPanel({ event }: { event: SecurityEvent }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"idle" | "false_alarm">("idle");
  const [editing, setEditing] = useState(event.review.status === "unreviewed");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const review = useMutation({
    mutationFn: (body: Parameters<typeof eventsApi.review>[1]) => eventsApi.review(event.id, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(["events", event.id], updated);
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      setEditing(false);
      setMode("idle");
      setReason("");
      setNote("");
    },
  });
  const errors = apiFieldErrors(review.error);
  const wording = falseLabel(event.type).toLowerCase();

  if (!editing) {
    return (
      <div className="space-y-3">
        <ReviewBadge status={event.review.status} type={event.type} />
        {event.review.reason && <p className="text-sm text-text">Reason: {event.review.reason}</p>}
        {event.review.note && <p className="text-sm text-text-muted">“{event.review.note}”</p>}
        {event.review.reviewed_at && (
          <p className="text-xs text-text-muted">Reviewed {formatDateTime(event.review.reviewed_at)}</p>
        )}
        <Button variant="secondary" onClick={() => setEditing(true)}>
          Change review
        </Button>
      </div>
    );
  }

  function submitFalse(e: FormEvent) {
    e.preventDefault();
    review.mutate({ status: "false_alarm", reason, note });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">Check the footage and its context. The AI may be wrong.</p>
      {review.isError && !Object.keys(errors).length && <Alert tone="error">{errorMessage(review.error)}</Alert>}
      {mode === "idle" ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => review.mutate({ status: "confirmed", note })} loading={review.isPending}>
            <CircleCheck className="size-4" aria-hidden="true" />
            Confirm event
          </Button>
          <Button variant="secondary" onClick={() => setMode("false_alarm")}>
            <Ban className="size-4" aria-hidden="true" />
            Mark as {wording}
          </Button>
        </div>
      ) : (
        <form onSubmit={submitFalse} className="space-y-4" noValidate>
          <SelectField label="Reason" value={reason} error={errors.reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Choose a reason</option>
            {FALSE_ALARM_REASONS[event.type].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </SelectField>
          <div>
            <label htmlFor="review-note" className="mb-1 block text-sm font-medium text-text">
              Note (optional)
            </label>
            <textarea
              id="review-note"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add context for this decision…"
              className={textareaClass}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={review.isPending}>
              Save as {wording}
            </Button>
            <Button variant="secondary" onClick={() => setMode("idle")}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {event.review.status !== "unreviewed" && mode === "idle" && (
        <button type="button" className={`${textLink} text-sm`} onClick={() => setEditing(false)}>
          Keep the current review
        </button>
      )}
    </div>
  );
}

/** IM-01: start an incident from this event. */
function CreateIncident({ event }: { event: SecurityEvent }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(EVENT_LABELS[event.type].replace("Potential ", "").replace(/^./, (c) => c.toUpperCase()) + ` at ${event.camera_name}`);
  const [severity, setSeverity] = useState<Severity>("medium");
  const create = useMutation({
    mutationFn: () => incidentsApi.create({ title, severity, event_id: event.id }),
    onSuccess: (incident) => {
      void queryClient.invalidateQueries({ queryKey: ["incidents"] });
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      router.push(`/homeowner/incidents/${incident.id}`);
    },
    onError: (error) => {
      // The event changed in the meantime (another tab): show how it is now.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ["events", event.id] });
      }
    },
  });
  const errors = apiFieldErrors(create.error);

  if (event.incident_id) {
    return (
      <p className="text-sm text-text">
        Part of{" "}
        <Link href={`/homeowner/incidents/${event.incident_id}`} className={textLink}>
          {event.incident_id}
        </Link>
      </p>
    );
  }
  if (event.review.status === "false_alarm") {
    return <p className="text-sm text-text-muted">Marked as {falseLabel(event.type).toLowerCase()}, so no incident is needed.</p>;
  }
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <FilePlus2 className="size-4" aria-hidden="true" />
        Create incident
      </Button>
    );
  }
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      {create.isError && !Object.keys(errors).length && <Alert tone="error">{errorMessage(create.error)}</Alert>}
      <TextField label="Incident title" value={title} maxLength={80} error={errors.title} onChange={(e) => setTitle(e.target.value)} />
      <SelectField label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
        {(["low", "medium", "critical"] as const).map((s) => (
          <option key={s} value={s}>
            {SEVERITY_LABEL[s]}
          </option>
        ))}
      </SelectField>
      <div className="flex gap-2">
        <Button type="submit" loading={create.isPending}>
          Create incident
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** EE-04, EE-06, SA-06, SA-07, FS-07 (PID07): one event with its evidence. */
export function EventDetail() {
  const { id } = useParams<{ id: string }>();
  const event = useQuery({ queryKey: ["events", id], queryFn: () => eventsApi.get(id) });
  const zones = useQuery({
    ...zonesQuery(event.data?.camera_id ?? undefined),
    enabled: Boolean(event.data?.camera_id && event.data.zone_id),
  });

  if (event.isPending) return <LoadingState />;
  if (event.isError) {
    const missing = event.error instanceof ApiError && event.error.status === 404;
    return (
      <Alert tone="error" title={missing ? "Event not found" : errorMessage(event.error)}>
        <Link href="/homeowner/events" className="font-medium underline">
          Back to events
        </Link>
      </Alert>
    );
  }
  const e = event.data;
  const zone = zones.data?.find((z) => z.id === e.zone_id) ?? null;

  return (
    <>
      <Link href="/homeowner/events" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Events
      </Link>
      <div className="mt-3 mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-text">
                <span className="font-mono">{e.id}</span> / {EVENT_LABELS[e.type]}
              </h1>
              {e.simulated && <SimulatedTag />}
            </div>
            <p className="mt-1 text-sm text-text-muted">Review the evidence before taking action.</p>
          </div>
          <ReviewBadge status={e.review.status} type={e.type} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <h2 className="mb-4 text-[15px] font-medium">Snapshot and clip</h2>
          <EventEvidence event={e} zone={zone} />
        </Card>
        <Card>
          <h2 className="text-[15px] font-medium">Event context</h2>
          <dl className="mt-4 space-y-4">
            <Fact label="Property">{e.property_name}</Fact>
            <Fact label="Camera">
              {e.camera_name}
              {e.camera_id === null && <span className="text-text-muted"> (removed)</span>}
            </Fact>
            <Fact label="Detected at">
              <span className="font-mono tabular-nums">{formatDateTime(e.occurred_at)}</span>
            </Fact>
            <Fact label="Zone">{e.zone_name ?? "None (whole image)"}</Fact>
            {e.loitering_seconds !== null && (
              <Fact label="Time in zone">
                <span className="font-mono tabular-nums">{duration(e.loitering_seconds)}</span>{" "}
                <span className="text-text-muted">(limit 60 s)</span>
              </Fact>
            )}
            <Fact label="AI confidence">
              <span className="font-mono tabular-nums">{percent(e.confidence)}</span> · not a certainty
            </Fact>
          </dl>
        </Card>
        <Card>
          <h2 className="mb-4 text-[15px] font-medium">Your review, your decision</h2>
          <ReviewPanel key={`${e.id}-${e.review.status}`} event={e} />
        </Card>
        <Card>
          <h2 className="mb-4 text-[15px] font-medium">Incident</h2>
          <CreateIncident event={e} />
        </Card>
      </div>
    </>
  );
}
