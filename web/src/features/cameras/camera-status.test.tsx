import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, MINUTE } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { renderSignedIn } from "@/test/render";
import { CAMERA_STATUS_POLL_MS } from "./camera-parts";
import { CamerasList } from "./cameras-list";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id)!;

async function getCamera(id: string) {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
  const res = await fetch(apiUrl(`/cameras/${id}`), { headers: { Authorization: `Bearer ${access_token}` } });
  return res.json();
}

async function simulate(id: string, health: string | null) {
  await fetch(apiUrl(`/__mock/cameras/${id}/simulate`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ health }),
  });
}

describe("camera status API (CM-04, mock)", () => {
  it("reports online while the on-premises machine receives video", async () => {
    const c = await getCamera("cam_front_gate");
    expect(c.status).toBe("online");
    expect(Date.parse(c.last_seen_at)).toBeGreaterThan(clock.now() - 2000);
  });

  it("goes offline when unreachable and keeps the last-seen time; back online on reconnect", async () => {
    const wentDownAt = clock.now();
    await simulate("cam_front_gate", "no_response");
    clock.advance(5 * MINUTE);
    const down = await getCamera("cam_front_gate");
    expect(down.status).toBe("offline");
    expect(Math.abs(Date.parse(down.last_seen_at) - wentDownAt)).toBeLessThan(1000);

    await simulate("cam_front_gate", null);
    expect((await getCamera("cam_front_gate")).status).toBe("online");
  });

  it("reports error when the camera rejects the credentials", async () => {
    await simulate("cam_front_gate", "auth_failed");
    expect((await getCamera("cam_front_gate")).status).toBe("error");
  });

  it("new cameras get their status from the first probe", async () => {
    const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
    const res = await fetch(apiUrl("/cameras"), {
      method: "POST",
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        property_id: "prp_ayesha_home",
        name: "Shed",
        rtsp_url: "rtsp://unreachable.invalid/s",
        username: "u",
        password: "p",
      }),
    });
    expect((await res.json()).status).toBe("offline");
  });

  it("a connection test updates the status", async () => {
    cam().password = "wrong";
    const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
    await fetch(apiUrl("/cameras/cam_front_gate/test"), {
      method: "POST",
      headers: { Authorization: `Bearer ${access_token}` },
    });
    expect((await getCamera("cam_front_gate")).status).toBe("error");
  });
});

describe("cameras list status (CM-04)", () => {
  afterEach(() => vi.useRealTimers());

  it("shows each camera's status and updates it without a reload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderSignedIn("usr_ayesha", <CamerasList />);
    const row = async (name: string) => (await screen.findByRole("link", { name })).closest("tr")!;
    expect(within(await row("Front gate")).getByText("Online")).toBeInTheDocument();
    expect(screen.queryByText("Needs attention")).not.toBeInTheDocument();

    await simulate("cam_front_gate", "no_response");
    await act(async () => vi.advanceTimersByTimeAsync(CAMERA_STATUS_POLL_MS));
    await waitFor(async () => expect(within(await row("Front gate")).getByText("Offline")).toBeInTheDocument());
    expect(screen.getByText("Needs attention")).toBeInTheDocument();
    expect(screen.getByText(/1 online/)).toBeInTheDocument();

    await simulate("cam_front_gate", null);
    await act(async () => vi.advanceTimersByTimeAsync(CAMERA_STATUS_POLL_MS));
    await waitFor(async () => expect(within(await row("Front gate")).getByText("Online")).toBeInTheDocument());
  });

  it("filters by status", async () => {
    await simulate("cam_backyard", "auth_failed");
    const { user } = await renderSignedIn("usr_ayesha", <CamerasList />);
    await screen.findByText("Front gate");
    await user.selectOptions(screen.getByLabelText("Status"), "error");
    await waitFor(() => expect(screen.queryByText("Front gate")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Backyard" })).toBeInTheDocument();
  });
});
