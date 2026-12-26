import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular";
import { useFonts } from "expo-font";
import { fontFamily } from "./tokens";

/** DESIGN.md 10.3: Geist Sans and Geist Mono, only the weights the app uses. */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    [fontFamily.regular]: Geist_400Regular,
    [fontFamily.medium]: Geist_500Medium,
    [fontFamily.semibold]: Geist_600SemiBold,
    [fontFamily.mono]: GeistMono_400Regular,
  });
  // If a font fails to load, carry on with the system font rather than a blank app.
  return loaded || error !== null;
}
