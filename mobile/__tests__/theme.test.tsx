import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";
import * as RN from "react-native";
import { ForceDarkTheme, THEME_STORAGE_KEY, ThemeProvider, useTheme } from "@/theme/theme";
import { colors } from "@/theme/tokens";

function Probe() {
  const { scheme, mode, color, setMode } = useTheme();
  return (
    <>
      <Text>{`${mode}:${scheme}:${color.bg}`}</Text>
      <Pressable onPress={() => setMode("dark")}>
        <Text>dark</Text>
      </Pressable>
    </>
  );
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

it("follows the phone setting by default", async () => {
  jest.spyOn(RN, "useColorScheme").mockReturnValue("dark");
  await render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  expect(await screen.findByText(`system:dark:${colors.dark.bg}`)).toBeTruthy();
});

it("remembers the chosen theme on the device", async () => {
  jest.spyOn(RN, "useColorScheme").mockReturnValue("light");
  await render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  await fireEvent.press(screen.getByText("dark"));
  expect(await screen.findByText(`dark:dark:${colors.dark.bg}`)).toBeTruthy();
  await waitFor(async () => expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe("dark"));
});

it("restores a saved theme when the app starts", async () => {
  jest.spyOn(RN, "useColorScheme").mockReturnValue("dark");
  await AsyncStorage.setItem(THEME_STORAGE_KEY, "light");
  await render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  expect(await screen.findByText(`light:light:${colors.light.bg}`)).toBeTruthy();
});

it("keeps sign-in screens dark even in the light theme", async () => {
  jest.spyOn(RN, "useColorScheme").mockReturnValue("light");
  await render(
    <ThemeProvider>
      <ForceDarkTheme>
        <Probe />
      </ForceDarkTheme>
    </ThemeProvider>,
  );
  expect(screen.getByText(`system:dark:${colors.dark.bg}`)).toBeTruthy();
});
