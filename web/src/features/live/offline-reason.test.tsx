import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { CameraDetail } from "@/features/cameras/camera-detail";
import { apiUrl } from "@/lib/config";
import type { CameraErrorReason } from "@/lib/api/types";
import { getDb } from "@/mocks/db";
import { toCamera } from "@/mocks/handlers/cameras";
import { server } from "@/mocks/node";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { LiveGrid } from "./live-grid";

/** The API answers like the backend does when the machine has stopped reporting (or never did). */
function offlineBecause(reason: CameraErrorReason) {
  const camera = getDb().cameras.find((c) => c.id === "cam_front_gate")!;
  camera.health = "no_response";
  const body = { ...toCamera(camera), status: "offline" as const, error_reason: reason };
  server.use(
    http.get(apiUrl("/cameras"), () => HttpResponse.json({ items: [body] })),
    http.get(apiUrl("/cameras/cam_front_gate"), () => HttpResponse.json(body)),
  );
}

describe("why a camera is offline (CM-10)", () => {
  it.each([
    ["machine_offline", /No report from the on-premises machine/],
    ["waiting_for_machine", /Waiting for the on-premises machine/],
  ] as const)("shows %s on the live grid and on the camera page", async (reason, text) => {
    offlineBecause(reason);
    const grid = await renderSignedIn("usr_ayesha", <LiveGrid layout="2x2" onLayoutChange={() => undefined} />);
    expect(await screen.findByText("Camera offline")).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Not live (1)" })).toBeInTheDocument();
    grid.unmount();

    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
