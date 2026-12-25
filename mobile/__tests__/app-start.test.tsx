import { renderRouter, screen } from "expo-router/testing-library";
import Index from "@/app/index";
import { ThemeProvider } from "@/theme/theme";

it("opens on the start screen", async () => {
  await renderRouter({ index: Index }, { initialUrl: "/", wrapper: ThemeProvider });
  expect(screen).toHavePathname("/");
  expect(screen.getByText("Secure Vision AI")).toBeTruthy();
});
