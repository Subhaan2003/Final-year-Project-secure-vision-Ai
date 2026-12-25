import { Redirect } from "expo-router";
import { LoadingScreen } from "@/components/ui/loading";
import { useAuth } from "@/lib/auth/auth-context";

/** Start: signed-in users go to their home screen, everyone else to sign in. */
export default function Index() {
  const { status } = useAuth();
  if (status === "loading") return <LoadingScreen />;
  return <Redirect href={status === "signedIn" ? "/home" : "/login"} />;
}
