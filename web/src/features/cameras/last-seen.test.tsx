import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { formatRelative } from "@/lib/format";
import { MINUTE } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { setHealth } from "@/mocks/handlers/cameras";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id)!;

async function getCamera(id: string) {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
  return (await fetch(apiUrl(`/cameras/${id}`), { headers: { Authorization: `Bearer ${access_token}` } })).json();
}

describe("last seen and error reason (CM-10)", () => {
  it("API gives a simple reason only when the camera is not online", async () => {
    expect((await getCamera("cam_front_gate")).error_reason).toBeNull();
    setHealth(cam(), "no_response");
    expect((await getCamera("cam_front_gate")).error_reason).toBe("no_response");
    setHealth(cam(), "auth_failed");
    expect((await getCamera("cam_front_gate")).error_reason).toBe("wrong_password");
  });

  it("camera page shows last seen and the reason for an offline camera", async () => {
    setHealth(cam(), "no_response");
    // Real time is used by the page, so move the "went down" moment 12 minutes back.
    cam().health_changed_at = Date.now() - 12 * MINUTE;
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText("12 minutes ago")).toBeInTheDocument();
    expect(screen.getByText("No response")).toBeInTheDocument();
    expect(screen.getByText(/Check that it has power/)).toBeInTheDocument();
    expect(screen.getByText("Offline")).toBeInTheDocument();
  });

  it("camera page shows 'Wrong password' for rejected credentials", async () => {
    setHealth(cam(), "auth_failed");
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText("Wrong password")).toBeInTheDocument();
    expect(screen.getByText("Error")).toBeInTheDocument();
  });

  it("an online camera shows 'Now (streaming)' and no problem", async () => {
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText("Now (streaming)")).toBeInTheDocument();
    expect(screen.queryByText("Problem")).not.toBeInTheDocument();
  });
});

describe("formatRelative", () => {
  it("formats durations", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(formatRelative("2026-12-08T11:59:30Z", now)).toBe("just now");
    expect(formatRelative("2026-12-08T11:59:00Z", now)).toBe("1 minute ago");
    expect(formatRelative("2026-12-08T09:00:00Z", now)).toBe("3 hours ago");
    expect(formatRelative("2026-12-06T12:00:00Z", now)).toBe("2 days ago");
  });
});
