"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCheck, Mail, MailOpen, Settings2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { secondaryLink } from "@/components/ui/link-styles";
import { Pagination } from "@/components/ui/pagination";
import { PillTabs } from "@/components/ui/pill-tabs";
import { RelativeTime } from "@/components/ui/relative-time";
import { SkeletonRows } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { notificationsApi } from "@/lib/api/endpoints/notifications";
import { EVENT_TYPES, type AppNotification, type EventType, type NotificationSettings } from "@/lib/api/preview-types";
import { errorMessage } from "@/lib/format";
import { EVENT_ICONS, EVENT_SHORT } from "./common";
import { SimulatedTag } from "./evidence";
import { NOTIFICATIONS_POLL_MS, camerasQuery } from "./queries";

type Filter = "all" | "unread";

/** An alert this much later than its event says so (e.g. the home had no internet). */
const LATE_MS = 5 * 60_000;
const isLate = (n: AppNotification) => Date.parse(n.created_at) - Date.parse(n.occurred_at) > LATE_MS;

/** NA: notification history with read / unread state. */
export function NotificationsList() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["notifications", filter, page],
    queryFn: () => notificationsApi.list({ unread: filter === "unread", page }),
    placeholderData: keepPreviousData,
    refetchInterval: NOTIFICATIONS_POLL_MS,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications"] });
  const setRead = useMutation({
    mutationFn: (v: { id: string; read: boolean }) => notificationsApi.setRead(v.id, v.read),
    onSuccess: refresh,
  });
  const readAll = useMutation({ mutationFn: notificationsApi.readAll, onSuccess: refresh });

  function open(n: AppNotification) {
    if (!n.read) setRead.mutate({ id: n.id, read: true });
    if (n.event_id) router.push(`/homeowner/events/${n.event_id}`);
  }

  const unread = list.data?.unread ?? 0;

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Alerts about new events, shown here in the app only."
        actions={
          <>
            <Button variant="secondary" disabled={unread === 0} loading={readAll.isPending} onClick={() => readAll.mutate()}>
              <CheckCheck className="size-4" aria-hidden="true" />
              Mark all as read
            </Button>
            <Link href="/homeowner/notifications/settings" className={secondaryLink}>
              <Settings2 className="size-4" aria-hidden="true" />
              Settings
            </Link>
          </>
        }
      />
      <Card flush>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <PillTabs<Filter>
            label="Show"
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setPage(1);
            }}
            options={[
              { value: "all", label: "All" },
              { value: "unread", label: `Unread (${unread})` },
            ]}
          />
        </div>
        {list.isPending && <SkeletonRows rows={5} />}
        {list.isError && (
          <Alert tone="error" className="m-4">
            {errorMessage(list.error)}
          </Alert>
        )}
        {list.data?.items.length === 0 && (
          <p className="p-8 text-center text-sm text-text-muted">{filter === "unread" ? "You are all caught up." : "No notifications yet."}</p>
        )}
        <ul className={`divide-y divide-border ${list.isPlaceholderData ? "opacity-60" : ""}`}>
          {list.data?.items.map((n) => {
            const Icon = EVENT_ICONS[n.event_type];
            return (
              <li key={n.id} className={`flex items-center gap-3 px-4 py-3 ${n.read ? "" : "bg-surface-raised"}`}>
                <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${n.read ? "" : "bg-accent"}`} />
                <Icon className="size-[18px] shrink-0 text-text-muted" aria-hidden="true" />
                <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                  <span className={`block truncate text-sm ${n.read ? "text-text" : "font-semibold text-text"}`}>{n.title}</span>
                  <span className="text-xs text-text-muted">
                    {n.read ? "Read" : "Unread"} · <RelativeTime iso={n.occurred_at} />
                    {isLate(n) && (
                      <>
                        {" "}
                        · received <RelativeTime iso={n.created_at} />
                      </>
                    )}
                  </span>
                </button>
                {n.simulated && <SimulatedTag />}
                <Button
                  variant="ghost"
                  className="px-2"
                  aria-label={n.read ? `Mark as unread: ${n.title}` : `Mark as read: ${n.title}`}
                  title={n.read ? "Mark as unread" : "Mark as read"}
                  onClick={() => setRead.mutate({ id: n.id, read: !n.read })}
                >
                  {n.read ? <Mail className="size-[18px]" aria-hidden="true" /> : <MailOpen className="size-[18px]" aria-hidden="true" />}
                </Button>
              </li>
            );
          })}
        </ul>
      </Card>
      {list.data && <Pagination page={list.data.page} pageSize={list.data.page_size} total={list.data.total} onPage={setPage} />}
    </>
  );
}

function SettingsForm({ initial }: { initial: NotificationSettings }) {
  const queryClient = useQueryClient();
  const cameras = useQuery(camerasQuery);
  const [byType, setByType] = useState(initial.by_type);
  const [byCamera, setByCamera] = useState(initial.by_camera);
  const save = useMutation({
    mutationFn: () => notificationsApi.saveSettings({ by_type: byType, by_camera: byCamera }),
    onSuccess: (s) => queryClient.setQueryData(["notification-settings"], s),
  });
  const cameraOn = (id: string) => byCamera[id] !== false;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="space-y-6"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-[15px] font-medium">By event type</h2>
          <div className="divide-y divide-border">
            {EVENT_TYPES.map((t: EventType) => (
              <Switch key={t} label={EVENT_SHORT[t]} checked={byType[t]} onChange={(v) => setByType({ ...byType, [t]: v })} />
            ))}
          </div>
        </Card>
        <Card>
          <h2 className="text-[15px] font-medium">By camera</h2>
          {cameras.isPending && <SkeletonRows rows={2} />}
          <div className="divide-y divide-border">
            {cameras.data?.map((c) => (
              <Switch
                key={c.id}
                label={c.name}
                description={c.property_name}
                checked={cameraOn(c.id)}
                onChange={(v) => setByCamera({ ...byCamera, [c.id]: v })}
              />
            ))}
          </div>
          {cameras.data?.length === 0 && <p className="mt-3 text-sm text-text-muted">No cameras yet.</p>}
        </Card>
      </div>
      <Alert tone="info">
        You get at most one alert per camera and event type every {initial.cooldown_minutes} minutes (alert cooldown, set by the
        Administrator). Events are always saved, even when the alert is off.
      </Alert>
      {save.isError && <Alert tone="error">{errorMessage(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Notification settings saved.</Alert>}
      <Button type="submit" loading={save.isPending}>
        Save settings
      </Button>
    </form>
  );
}

/** NA: notification settings per event type and per camera. */
export function NotificationSettingsScreen() {
  const settings = useQuery({ queryKey: ["notification-settings"], queryFn: notificationsApi.settings });
  return (
    <>
      <Link href="/homeowner/notifications" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Notifications
      </Link>
      <div className="mt-3">
        <PageHeader title="Notification settings" description="Choose which events give you an alert in the app." />
      </div>
      {settings.isPending && <SkeletonRows rows={4} />}
      {settings.isError && <Alert tone="error">{errorMessage(settings.error)}</Alert>}
      {settings.data && <SettingsForm initial={settings.data} />}
    </>
  );
}
