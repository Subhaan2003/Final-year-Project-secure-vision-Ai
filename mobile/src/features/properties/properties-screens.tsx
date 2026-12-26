import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ChevronRight, House } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { listCameras } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { propertiesApi } from "@/lib/api/properties";
import type { Property } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";
import type { PropertyValues } from "@/lib/validation/property";
import { CameraCard } from "@/features/cameras/camera-card";
import { CAMERA_STATUS_POLL_MS } from "@/features/cameras/camera-parts";
import { useTheme } from "@/theme/theme";
import { radius, size, space } from "@/theme/tokens";
import { PropertyForm } from "./property-form";

export const propertiesQueryKey = ["properties"] as const;
const propertyQueryKey = (id: string) => ["properties", id] as const;

function Loading({ label }: { label: string }) {
  const { color } = useTheme();
  return <ActivityIndicator accessibilityLabel={label} color={color.text} style={{ marginTop: space.xl }} />;
}

function PropertyRow({ property, onPress }: { property: Property; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${property.name}, ${property.address}, ${property.city}`}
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
      <House size={size.icon} strokeWidth={1.5} color={color.textMuted} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label">{property.name}</Text>
        <Text variant="small" tone="muted">
          {property.address}, {property.city}
        </Text>
      </View>
      <ChevronRight size={20} strokeWidth={1.5} color={color.textMuted} />
    </Pressable>
  );
}

/** UP-04: the Homeowner's properties (as on the web Properties page). */
export function PropertiesList() {
  const router = useRouter();
  const properties = useQuery({ queryKey: propertiesQueryKey, queryFn: propertiesApi.list });
  const add = () => router.push("/account/properties/new");

  return (
    <Screen edges={["left", "right"]}>
      <Text tone="muted">The homes you monitor. Add each camera to the property where it is installed.</Text>
      {properties.isPending && <Loading label="Loading properties" />}
      {properties.isError && (
        <View style={{ gap: space.sm }}>
          <Alert tone="error">{errorMessage(properties.error)}</Alert>
          <Button title="Try again" variant="secondary" onPress={() => void properties.refetch()} />
        </View>
      )}
      {properties.data?.length === 0 && (
        <View style={{ alignItems: "center", paddingVertical: space.xl, gap: space.sm }}>
          <Text variant="sectionTitle">No properties yet</Text>
          <Text tone="muted" style={{ textAlign: "center" }}>
            Register your home to start adding cameras.
          </Text>
          <View style={{ alignSelf: "stretch", marginTop: space.md }}>
            <Button title="Add your first property" onPress={add} />
          </View>
        </View>
      )}
      {properties.data && properties.data.length > 0 && (
        <>
          <View style={{ gap: space.md }}>
            {properties.data.map((p) => (
              <PropertyRow
                key={p.id}
                property={p}
                onPress={() => router.push({ pathname: "/account/properties/[id]", params: { id: p.id } })}
              />
            ))}
          </View>
          <Button title="Add property" onPress={add} />
        </>
      )}
    </Screen>
  );
}

/** UP-04: register a new property, then open it. */
export function NewProperty() {
  const router = useRouter();
  const queryClient = useQueryClient();

  async function create(values: PropertyValues) {
    const created = await propertiesApi.create(values);
    queryClient.setQueryData(propertyQueryKey(created.id), created);
    await queryClient.invalidateQueries({ queryKey: propertiesQueryKey, exact: true });
    router.replace({ pathname: "/account/properties/[id]", params: { id: created.id, added: "1" } });
  }

  return (
    <Screen edges={["left", "right"]}>
      <Text tone="muted">Register a home you want to monitor.</Text>
      <PropertyForm submitLabel="Add property" onSubmit={create} />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant="small" tone="muted">
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

/** The cameras installed at one property, with live status (as on the web property page). */
function PropertyCameras({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => listCameras(propertyId),
    refetchInterval: CAMERA_STATUS_POLL_MS,
  });
  const addCamera = () => router.push({ pathname: "/cameras/new", params: { property_id: propertyId } });
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Text variant="sectionTitle">Cameras at this property</Text>
        {!!cameras.data?.length && (
          <Pressable accessibilityRole="button" onPress={addCamera} hitSlop={8}>
            <Text variant="label" tone="accent">
              Add camera
            </Text>
          </Pressable>
        )}
      </View>
      {cameras.isPending && <Loading label="Loading cameras" />}
      {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}
      {cameras.data?.length === 0 && (
        <Card>
          <Text variant="label" style={{ textAlign: "center" }}>
            No cameras at this property yet
          </Text>
          <Button title="Add your first camera" onPress={addCamera} />
        </Card>
      )}
      {cameras.data?.map((c) => (
        <CameraCard
          key={c.id}
          camera={c}
          now={cameras.dataUpdatedAt}
          onPress={() => router.push({ pathname: "/cameras/[id]", params: { id: c.id } })}
        />
      ))}
    </View>
  );
}

/** UP-04: a property's details, editing (no delete, as on the web) and its cameras. */
export function PropertyDetail({ id, added = false }: { id: string; added?: boolean }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(added ? "Property added." : null);
  const property = useQuery({ queryKey: propertyQueryKey(id), queryFn: () => propertiesApi.get(id) });

  async function save(values: PropertyValues) {
    const updated = await propertiesApi.update(id, values);
    queryClient.setQueryData(propertyQueryKey(id), updated);
    await queryClient.invalidateQueries({ queryKey: propertiesQueryKey, exact: true });
    setEditing(false);
    setNotice("Changes saved.");
  }

  if (property.isPending) {
    return (
      <Screen edges={["left", "right"]}>
        <Loading label="Loading property" />
      </Screen>
    );
  }
  if (property.isError) {
    const missing = property.error instanceof ApiError && property.error.status === 404;
    return (
      <Screen edges={["left", "right"]}>
        <Text variant="sectionTitle">{missing ? "Property not found" : "Could not load the property"}</Text>
        <Text tone="muted">
          {missing ? "It may not exist, or it belongs to another account." : errorMessage(property.error)}
        </Text>
        {!missing && <Button title="Try again" variant="secondary" onPress={() => void property.refetch()} />}
      </Screen>
    );
  }

  const p = property.data;
  return (
    <Screen edges={["left", "right"]}>
      <Text variant="screenTitle">{p.name}</Text>
      {notice && <Alert tone="success">{notice}</Alert>}
      <Card>
        {editing ? (
          <PropertyForm
            defaultValues={{ name: p.name, address: p.address, city: p.city }}
            submitLabel="Save changes"
            onSubmit={save}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <Row label="Address" value={p.address} />
            <Row label="City" value={p.city} />
            <Button
              title="Edit"
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setEditing(true);
              }}
            />
          </>
        )}
      </Card>
      <PropertyCameras propertyId={id} />
    </Screen>
  );
}
