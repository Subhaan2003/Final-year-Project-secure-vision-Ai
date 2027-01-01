import { focusManager, QueryClient } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";

/** Shared cache for API data. It is emptied on sign-out (auth-context). */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A 401 signs the user out and a 403 will not change on retry.
      retry: (count, error) => {
        const status = (error as { status?: number }).status;
        return count < 2 && status !== 401 && status !== 403;
      },
    },
  },
});

// Refresh data when the app comes back to the foreground.
if (Platform.OS !== "web") {
  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener("change", (state) => setFocused(state === "active"));
    return () => sub.remove();
  });
}
