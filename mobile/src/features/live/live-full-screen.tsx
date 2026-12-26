import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LoadingScreen } from "@/components/ui/loading";
import { Text } from "@/components/ui/text";
import { getCamera } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { errorMessage } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";
import { LivePlayer } from "./live-player";

/**
 * LM-01 / LM-07: one camera, full screen, without the tab bar. Turning the phone
 * sideways shows it in landscape (the app follows the phone's rotation).
 */
export function LiveFullScreen({ id }: { id: string }) {
  const { color } = useTheme();
  const router = useRouter();
  const camera = useQuery({ queryKey: ["cameras", id], queryFn: () => getCamera(id) });
  const close = () => (router.canGoBack() ? router.back() : router.replace("/live"));

  if (camera.isPending) return <LoadingScreen />;
  if (camera.isError) {
    const missing = camera.error instanceof ApiError && camera.error.status === 404;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: color.bg, padding: space.lg, gap: space.lg }}>
        <Alert tone="error">{missing ? "Camera not found." : errorMessage(camera.error)}</Alert>
        <Button title="Close" variant="secondary" onPress={close} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }}>
      <StatusBar hidden />
      <View style={{ flex: 1 }}>
        <LivePlayer camera={camera.data} variant="full" onExitFullScreen={close} />
      </View>
      <Text variant="small" tone="muted" style={{ padding: space.md, textAlign: "center" }}>
        Audio is off. Your phone never receives the camera&apos;s address or password.
      </Text>
    </SafeAreaView>
  );
}
