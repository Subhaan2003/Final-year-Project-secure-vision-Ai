import { Redirect } from "expo-router";
import { LoadingScreen } from "@/components/ui/loading";
import { useAuth } from "@/lib/auth/auth-context";
import { homePathFor } from "@/lib/auth/home";

/** Start: signed-in users go to their start screen (by role), everyone else to sign in. */
export default function Index() {
  const { status, me } = useAuth();
  if (status === "loading") return <LoadingScreen />;
  return <Redirect href={status === "signedIn" ? homePathFor(me?.user.role) : "/login"} />;
}
