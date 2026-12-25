import { renderRouter, screen } from "expo-router/testing-library";
import Index from "@/app/index";

it("opens on the start screen", async () => {
  await renderRouter({ index: Index }, { initialUrl: "/" });
  expect(screen).toHavePathname("/");
  expect(screen.getByText("Secure Vision AI")).toBeTruthy();
});
