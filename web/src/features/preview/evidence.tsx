"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Film, FlaskConical, ImageOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/spinner";
import { ToneBadge } from "@/components/ui/status-badge";
import { evidenceApi } from "@/lib/api/endpoints/events";
import { ApiError } from "@/lib/api/errors";
import { EVENT_LABELS, type SecurityEvent, type Zone } from "@/lib/api/preview-types";
import { config } from "@/lib/config";
import { errorMessage, formatDate } from "@/lib/format";
import { EventMedia, EventThumb, H, W, ZoneShape } from "./scene";

/** Mock mode draws a placeholder scene; live mode shows the real file from the private bucket. */
const DRAWN = config.apiMode === "mock";

/** A signed link works for 5 minutes, so a new one is fetched a little earlier. */
const LINK_FRESH_MS = 4 * 60_000;

const evidenceIdOf = (e: SecurityEvent) => (e.media.kind === "none" ? null : e.media.evidence_id);

/** Test data sent by the simulator, so nobody takes it for a real detection. */
export function SimulatedTag() {
  return <ToneBadge tone="neutral" Icon={FlaskConical} label="Simulated" />;
}

const isPast = (iso: string) => Date.parse(iso) <= Date.now();

/** EE-08: when the daily cleanup deletes this event's snapshot or clip. */
export function EvidenceDeleteDate({ event }: { event: SecurityEvent }) {
  if (!event.evidence_delete_at) return null;
  const what = event.media.kind === "clip" ? "clip" : "snapshot";
  return (
    <p className="text-xs text-text-muted">
      {isPast(event.evidence_delete_at)
        ? `The time this ${what} is kept is over. The next daily cleanup deletes it.`
        : `This ${what} is kept until ${formatDate(event.evidence_delete_at)}. The daily cleanup then deletes it; the event stays.`}
    </p>
  );
}

function NoEvidence({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex aspect-video flex-col items-center justify-center rounded-[var(--radius-button)] bg-surface-sunken p-4 text-center">
      <ImageOff className="size-6 text-text-muted" aria-hidden="true" />
      <p className="mt-2 text-sm font-medium text-text">{title}</p>
      {children && <p className="mt-1 max-w-sm text-xs text-text-muted">{children}</p>}
    </div>
  );
}

/** The browser saves the file instead of opening it ("download" is Supabase Storage's own option). */
function saveFrom(url: string, filename: string) {
  const target = new URL(url);
  target.searchParams.set("download", filename);
  const link = document.createElement("a");
  link.href = target.toString();
  link.rel = "noreferrer";
  document.body.append(link);
  link.click();
  link.remove();
}

function EvidenceFile({ event, evidenceId, zone }: { event: SecurityEvent; evidenceId: string; zone: Zone | null }) {
  const [broken, setBroken] = useState(false);
  const link = useQuery({
    queryKey: ["evidence-url", evidenceId],
    queryFn: () => evidenceApi.viewUrl(evidenceId),
    staleTime: LINK_FRESH_MS,
  });
  const download = useMutation({
    // A new link: the one on the page may have expired.
    mutationFn: () => evidenceApi.viewUrl(evidenceId),
    onSuccess: (url) => saveFrom(url, `${event.id}-evidence.${new URL(url).pathname.split(".").pop()}`),
  });
  const isClip = event.media.kind === "clip";

  if (link.isPending) return <LoadingState />;
  if (link.isError && link.error instanceof ApiError && link.error.status === 404) {
    return (
      <NoEvidence title="The evidence is not available">
        The machine did not upload the {isClip ? "clip" : "snapshot"} for this event.
      </NoEvidence>
    );
  }
  if (link.isError || broken) {
    return (
      <div className="space-y-3">
        <Alert tone="error">
          {link.isError ? errorMessage(link.error) : `The ${isClip ? "clip" : "snapshot"} could not be loaded.`}
        </Alert>
        <Button
          variant="secondary"
          loading={link.isFetching}
          onClick={() => void link.refetch().then(() => setBroken(false))}
        >
          Try again
        </Button>
      </div>
    );
  }
  const label = `${isClip ? "Clip" : "Snapshot"}: ${EVENT_LABELS[event.type]} at ${event.camera_name}`;
  return (
    <div>
      <div className="relative overflow-hidden rounded-[var(--radius-button)] bg-surface-sunken">
        {isClip ? (
          <video
            src={link.data}
            controls
            muted
            playsInline
            preload="metadata"
            aria-label={label}
            className="block w-full"
            onError={() => setBroken(true)}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a private 5-minute link must not go through the image optimizer
          <img src={link.data} alt={label} className="block w-full" onError={() => setBroken(true)} />
        )}
        {zone && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 size-full"
            role="img"
            aria-label={`Zone ${zone.name}`}
          >
            <ZoneShape zone={zone} showLabel={false} />
          </svg>
        )}
      </div>
      {download.isError && (
        <Alert tone="error" className="mt-3">
          {errorMessage(download.error)}
        </Alert>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-muted">
          {event.media.kind === "clip" ? `Short clip (${event.media.seconds} s)` : "Snapshot"}
          {event.simulated && " · test image from the simulator, not camera footage"}
        </p>
        <Button variant="secondary" onClick={() => download.mutate()} loading={download.isPending}>
          <Download className="size-4" aria-hidden="true" />
          Download evidence
        </Button>
      </div>
      <EvidenceDeleteDate event={event} />
    </div>
  );
}

/** EE-04 / EE-06: the event's snapshot or clip, or why there is none. */
export function EventEvidence({ event, zone }: { event: SecurityEvent; zone: Zone | null }) {
  if (event.media.kind === "none") {
    return <NoEvidence title="No snapshot or clip">The machine sent this event without evidence.</NoEvidence>;
  }
  if (event.media.evidence_id === null) {
    return (
      <NoEvidence title="The evidence was deleted">
        Snapshots and clips are deleted after the retention period, or when their camera is removed. The event stays.
      </NoEvidence>
    );
  }
  if (DRAWN) {
    return (
      <div className="space-y-2">
        <EventMedia event={event} zone={zone} />
        <EvidenceDeleteDate event={event} />
      </div>
    );
  }
  // A zone that was changed later is not the one the event happened in.
  const sameZone = zone && Date.parse(zone.updated_at) <= Date.parse(event.occurred_at) ? zone : null;
  return <EvidenceFile key={event.media.evidence_id} event={event} evidenceId={event.media.evidence_id} zone={sameZone} />;
}

/** Links for the small pictures in a list. */
export function useThumbLinks(events: SecurityEvent[], enabled: boolean): Record<string, string | null> {
  const ids = events.filter((e) => e.media.kind === "snapshot").map(evidenceIdOf).filter((id) => id !== null);
  const links = useQuery({
    queryKey: ["evidence-url", "list", ids],
    queryFn: () => evidenceApi.viewUrls(ids),
    enabled: enabled && !DRAWN && ids.length > 0,
    staleTime: LINK_FRESH_MS,
  });
  return links.data ?? {};
}

/** Small picture of an event in a list; an icon when there is none. */
export function EvidenceThumb({ event, link }: { event: SecurityEvent; link?: string | null }) {
  const [brokenLink, setBrokenLink] = useState<string | null>(null);
  if (DRAWN) return <EventThumb event={event} />;
  const Icon = event.media.kind === "clip" && event.media.evidence_id ? Film : ImageOff;
  return (
    <span
      className="flex aspect-video w-24 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-sunken"
      aria-hidden="true"
    >
      {link && link !== brokenLink ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private 5-minute link must not go through the image optimizer
        <img src={link} alt="" loading="lazy" className="size-full object-cover" onError={() => setBrokenLink(link)} />
      ) : (
        <Icon className="size-5 text-text-muted" />
      )}
    </span>
  );
}
