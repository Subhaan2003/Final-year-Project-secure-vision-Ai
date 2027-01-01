import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { LiveGrid } from "@/features/live/live-grid";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { toCamera } from "@/mocks/handlers/cameras";
import { server } from "@/mocks/node";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";

const text = /This camera sends H\.265\. Change it to H\.264 in the camera's settings\./;

describe("a camera that does not send H.264", () => {
  it("says what to change on the live grid and on the camera page", async () => {
    const camera = getDb().cameras.find((c) => c.id === "cam_front_gate")!;
    camera.health = "auth_failed"; // the mock gateway answers "error", like the backend for this camera
    const body = { ...toCamera(camera), status: "error" as const, error_reason: null, unsupported_codec: "H.265" };
    server.use(
      http.get(apiUrl("/cameras"), () => HttpResponse.json({ items: [body] })),
      http.get(apiUrl("/cameras/cam_front_gate"), () => HttpResponse.json(body)),
    );
    const grid = await renderSignedIn("usr_ayesha", <LiveGrid layout="2x2" onLayoutChange={() => undefined} />);
    expect(await screen.findByText("Feed unavailable")).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    grid.unmount();

    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByText("Video format not supported")).toBeInTheDocument();
  });
});
