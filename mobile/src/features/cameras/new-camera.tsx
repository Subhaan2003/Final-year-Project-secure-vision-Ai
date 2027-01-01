import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LoadingScreen } from "@/components/ui/loading";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { errorMessage } from "@/lib/format";
import { space } from "@/theme/tokens";
import { NewCameraForm, propertiesQuery } from "./camera-forms";

/** CM-01: add a camera at one of the Homeowner's properties, then open it. */
export function NewCamera({ propertyId }: { propertyId?: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const properties = useQuery(propertiesQuery);

  if (properties.isPending) return <LoadingScreen />;
  if (properties.isError) {
    return (
      <Screen edges={["left", "right"]}>
        <Alert tone="error">{errorMessage(properties.error)}</Alert>
        <Button title="Try again" variant="secondary" onPress={() => void properties.refetch()} />
      </Screen>
    );
  }
  if (properties.data.length === 0) {
    return (
      <Screen edges={["left", "right"]}>
        <Alert tone="warning">Add a property first. Every camera belongs to one of your properties.</Alert>
        <Button title="Add property" onPress={() => router.push("/account/properties/new")} />
      </Screen>
    );
  }

  return (
    <Screen edges={["left", "right"]}>
      <View style={{ gap: space.xs }}>
        <Text tone="muted">Connect an IP camera at one of your properties.</Text>
      </View>
      <NewCameraForm
        properties={properties.data}
        propertyId={propertyId}
        onCancel={() => router.back()}
        onAdded={async (created) => {
          queryClient.setQueryData(["cameras", created.id], created);
          await queryClient.invalidateQueries({ queryKey: ["cameras"] });
          router.replace({ pathname: "/cameras/[id]", params: { id: created.id, added: "1" } });
        }}
      />
    </Screen>
  );
}
