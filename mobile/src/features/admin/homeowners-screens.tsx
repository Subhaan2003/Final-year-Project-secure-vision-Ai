import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ChevronRight, Plus } from "lucide-react-native";
import { useDeferredValue, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert as NativeAlert, Pressable, ScrollView, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { Screen } from "@/components/ui/screen";
import { StatusBadge } from "@/components/ui/status-badge";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { homeownersApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/errors";
import type { AccountStatus, Homeowner } from "@/lib/api/types";
import { errorMessage, formatDateTime, formatRelative } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { radius, size, space } from "@/theme/tokens";
import { AuditLogList } from "./audit-log";
import { HomeownerForm } from "./homeowner-form";

type Notice = { tone: "success" | "error"; text: string } | null;

export function HomeownerStatusBadges({ homeowner }: { homeowner: Homeowner }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
      {homeowner.status === "active" && <StatusBadge kind="active" />}
      {homeowner.status === "invited" && <StatusBadge kind="invited" />}
      {homeowner.status === "deactivated" && <StatusBadge kind="deactivated" />}
      {homeowner.locked_until && <StatusBadge kind="locked" />}
      {homeowner.totp_enabled && <StatusBadge kind="twoFactor" />}
    </View>
  );
}

const statusFilters: { value: AccountStatus | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "invited", label: "Invited" },
  { value: "deactivated", label: "Deactivated" },
];

function FilterPill({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        minHeight: 36,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        justifyContent: "center",
        borderWidth: 1,
        borderColor: selected ? color.primary : color.border,
        backgroundColor: selected ? color.primary : color.surface,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text variant="label" style={{ color: selected ? color.onPrimary : color.text }}>
        {label}
      </Text>
    </Pressable>
  );
}

function HomeownerRow({ homeowner, now, onPress }: { homeowner: Homeowner; now: number; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Pressable
      testID={`homeowner-${homeowner.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Manage ${homeowner.full_name}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: color.border,
        backgroundColor: color.surface,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Text variant="label">{homeowner.full_name}</Text>
        <Text variant="small" tone="muted">
          {homeowner.email} · {homeowner.phone}
        </Text>
        <HomeownerStatusBadges homeowner={homeowner} />
        <Text variant="small" tone="muted">
          Created {formatRelative(homeowner.created_at, now)}
        </Text>
      </View>
      <ChevronRight size={20} strokeWidth={1.5} color={color.textMuted} />
    </Pressable>
  );
}

/** UP-02: Homeowner accounts with search and status filter (as on the web). */
export function HomeownersList() {
  const router = useRouter();
  const { color } = useTheme();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<AccountStatus | "">("");
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(search.trim());
  const query = useQuery({
    queryKey: ["homeowners", { search: deferredSearch, status, page }],
    queryFn: () => homeownersApi.list({ search: deferredSearch || undefined, status: status || undefined, page }),
    placeholderData: keepPreviousData,
  });
  const add = () => router.push("/homeowners/new");

  return (
    <Screen edges={["top", "left", "right"]}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Text variant="screenTitle">Homeowners</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add Homeowner"
          onPress={add}
          hitSlop={4}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: space.xs,
            minHeight: size.touchTarget,
            paddingHorizontal: space.md,
            borderRadius: radius.control,
            backgroundColor: color.primary,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Plus size={18} strokeWidth={2} color={color.onPrimary} />
          <Text variant="label" style={{ color: color.onPrimary }}>
            Add Homeowner
          </Text>
        </Pressable>
      </View>
      <Text tone="muted">Create and manage Homeowner accounts. New Homeowners get an email to set their password.</Text>
      <TextField
        label="Search"
        placeholder="Name, email or phone"
        value={search}
        onChangeText={(v) => {
          setSearch(v);
          setPage(1);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel="Status"
        contentContainerStyle={{ gap: space.sm }}
      >
        {statusFilters.map((f) => (
          <FilterPill
            key={f.label}
            label={f.label}
            selected={status === f.value}
            onPress={() => {
              setStatus(f.value);
              setPage(1);
            }}
          />
        ))}
      </ScrollView>
      {query.isPending && <ActivityIndicator accessibilityLabel="Loading Homeowners" color={color.text} />}
      {query.isError && <Alert tone="error">{errorMessage(query.error)}</Alert>}
      {query.data?.items.length === 0 &&
        (deferredSearch || status ? (
          <Text tone="muted" style={{ textAlign: "center" }}>
            No Homeowners match your filters.
          </Text>
        ) : (
          <View style={{ alignItems: "center", gap: space.sm, paddingVertical: space.lg }}>
            <Text variant="sectionTitle">No Homeowners yet</Text>
            <Text tone="muted">New Homeowners get an email to set their password.</Text>
            <View style={{ alignSelf: "stretch" }}>
              <Button title="Add your first Homeowner" onPress={add} />
            </View>
          </View>
        ))}
      {query.data && query.data.items.length > 0 && (
        <View style={{ gap: space.md }}>
          {query.data.items.map((h) => (
            <HomeownerRow
              key={h.id}
              homeowner={h}
              now={query.dataUpdatedAt}
              onPress={() => router.push({ pathname: "/homeowners/[id]", params: { id: h.id } })}
            />
          ))}
        </View>
      )}
      {query.data && (
        <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
      )}
    </Screen>
  );
}

/** UP-02: create a Homeowner. The system emails a set-password link. */
export function NewHomeowner() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <Screen edges={["left", "right"]}>
      <Text tone="muted">
        We will email a link so the Homeowner can set their own password. The link expires after 15 minutes and can be
        sent again.
      </Text>
      <HomeownerForm
        submitLabel="Create Homeowner"
        onCancel={() => router.back()}
        onSubmit={async (values) => {
          const created = await homeownersApi.create(values);
          await queryClient.invalidateQueries({ queryKey: ["homeowners"] });
          router.replace({ pathname: "/homeowners/[id]", params: { id: created.id, created: "1" } });
        }}
      />
    </Screen>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant="small" tone="muted">
        {label}
      </Text>
      {typeof children === "string" ? <Text>{children}</Text> : children}
    </View>
  );
}

/** Asks first with the phone's own dialog (the web's confirm dialog, with the same words). */
function confirmAction(title: string, message: string, confirmLabel: string, destructive: boolean, onConfirm: () => void) {
  NativeAlert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: confirmLabel, style: destructive ? "destructive" : "default", onPress: onConfirm },
  ]);
}

/** UP-02 / UP-09 / UP-10: view, edit, deactivate or reactivate a Homeowner; reset 2FA; audit trail. */
export function HomeownerDetail({ id, created = false }: { id: string; created?: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<Notice>(
    created ? { tone: "success", text: "Homeowner created. A set-password email has been sent." } : null,
  );
  const homeowner = useQuery({ queryKey: ["homeowners", id], queryFn: () => homeownersApi.get(id) });

  const refresh = (updated?: Homeowner) => {
    if (updated) queryClient.setQueryData(["homeowners", id], updated);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["homeowners"] }),
      queryClient.invalidateQueries({ queryKey: ["audit-log"] }),
    ]);
  };
  const onError = (error: unknown) => setNotice({ tone: "error", text: errorMessage(error) });

  const deactivate = useMutation({
    mutationFn: () => homeownersApi.deactivate(id),
    onSuccess: async (updated) => {
      setNotice({ tone: "success", text: "Account deactivated. The Homeowner has been signed out." });
      await refresh(updated);
    },
    onError,
  });
  const reactivate = useMutation({
    mutationFn: () => homeownersApi.reactivate(id),
    onSuccess: async (updated) => {
      setNotice({
        tone: "success",
        text:
          updated.status === "invited"
            ? "Account reactivated. The Homeowner still needs to set a password; resend the link if needed."
            : "Account reactivated. The Homeowner can sign in again.",
      });
      await refresh(updated);
    },
    onError,
  });
  const reset2fa = useMutation({
    mutationFn: () => homeownersApi.resetTwoFactor(id),
    onSuccess: async (updated) => {
      setNotice({
        tone: "success",
        text: "Two-factor authentication has been reset. The Homeowner can sign in with their password and set it up again.",
      });
      await refresh(updated);
    },
    onError,
  });
  const sendLink = useMutation({
    mutationFn: () => homeownersApi.sendPasswordLink(id),
    onSuccess: async () => {
      setNotice({ tone: "success", text: "A new set-password link has been emailed." });
      await refresh();
    },
    onError,
  });

  if (homeowner.isPending) {
    return (
      <Screen edges={["left", "right"]}>
        <ActivityIndicator accessibilityLabel="Loading Homeowner" />
      </Screen>
    );
  }
  if (homeowner.isError) {
    const missing = homeowner.error instanceof ApiError && homeowner.error.status === 404;
    return (
      <Screen edges={["left", "right"]}>
        <Alert tone="error">{missing ? "Homeowner not found" : "Could not load this Homeowner"}</Alert>
        <Button title="Back to Homeowners" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }
  const h = homeowner.data;

  return (
    <Screen edges={["left", "right"]}>
      <View style={{ gap: 2 }}>
        <Text variant="screenTitle">{h.full_name}</Text>
        <Text tone="muted">{h.email}</Text>
      </View>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <Card>
        <Text variant="sectionTitle">Details</Text>
        {editing ? (
          <HomeownerForm
            defaultValues={{ full_name: h.full_name, email: h.email, phone: h.phone }}
            submitLabel="Save changes"
            onCancel={() => setEditing(false)}
            onSubmit={async (values) => {
              const updated = await homeownersApi.update(id, values);
              setEditing(false);
              setNotice({ tone: "success", text: "Changes saved." });
              await refresh(updated);
            }}
          />
        ) : (
          <>
            <Row label="Full name">{h.full_name}</Row>
            <Row label="Email">{h.email}</Row>
            <Row label="Phone">{h.phone}</Row>
            <Row label="Status">
              <HomeownerStatusBadges homeowner={h} />
            </Row>
            {h.locked_until && <Row label="Locked until">{formatDateTime(h.locked_until)}</Row>}
            <Row label="Created">{formatRelative(h.created_at, homeowner.dataUpdatedAt)}</Row>
            <Button
              title="Edit details"
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setEditing(true);
              }}
            />
          </>
        )}
      </Card>

      <Card>
        <Text variant="sectionTitle">Account</Text>
        {h.status === "invited" && (
          <View style={{ gap: space.sm }}>
            <Text variant="small" tone="muted">
              This Homeowner has not set a password yet. Set-password links expire after 15 minutes.
            </Text>
            <Button
              title="Resend set-password link"
              variant="secondary"
              loading={sendLink.isPending}
              onPress={() => sendLink.mutate()}
            />
          </View>
        )}
        {h.totp_enabled && (
          <View style={{ gap: space.sm }}>
            <Text variant="small" tone="muted">
              Two-factor authentication is on. If the Homeowner lost their phone, reset it so they can sign in with
              their password.
            </Text>
            <Button
              title="Reset two-factor authentication"
              variant="secondary"
              loading={reset2fa.isPending}
              onPress={() =>
                confirmAction(
                  `Reset two-factor authentication for ${h.full_name}?`,
                  "Only do this after confirming the Homeowner's identity. They will be able to sign in with just their password until they set up two-factor authentication again. This is written to the audit log.",
                  "Reset 2FA",
                  true,
                  () => reset2fa.mutate(),
                )
              }
            />
          </View>
        )}
        {h.status !== "deactivated" ? (
          <View style={{ gap: space.sm }}>
            <Text variant="small" tone="muted">
              Deactivating signs the Homeowner out and blocks sign-in. You can reactivate the account later.
            </Text>
            <Button
              title="Deactivate account"
              variant="danger"
              loading={deactivate.isPending}
              onPress={() =>
                confirmAction(
                  `Deactivate ${h.full_name}?`,
                  "They will be signed out on all devices and will not be able to sign in until an Administrator reactivates the account.",
                  "Deactivate",
                  true,
                  () => deactivate.mutate(),
                )
              }
            />
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Text variant="small" tone="muted">
              This account is deactivated. The Homeowner cannot sign in.
            </Text>
            <Button
              title="Reactivate account"
              loading={reactivate.isPending}
              onPress={() =>
                confirmAction(
                  `Reactivate ${h.full_name}?`,
                  "They will be able to sign in again with their existing password.",
                  "Reactivate",
                  false,
                  () => reactivate.mutate(),
                )
              }
            />
          </View>
        )}
      </Card>

      <Card>
        <Text variant="sectionTitle">Audit trail</Text>
        <AuditLogList targetId={id} />
      </Card>
    </Screen>
  );
}
