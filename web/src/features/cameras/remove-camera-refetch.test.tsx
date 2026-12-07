import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { server } from "@/mocks/node";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";

describe("removing a camera", () => {
  it("does not refetch the deleted camera (no 404 request)", async () => {
    const hits = vi.fn();
    server.events.on("request:start", ({ request }) => {
      if (request.method === "GET" && request.url === apiUrl("/cameras/cam_backyard")) hits();
    });
    nav.params = { id: "cam_backyard" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await screen.findByRole("heading", { name: "Backyard" });
    expect(hits).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Remove camera" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/homeowner/cameras?removed=1"));
    expect(hits).toHaveBeenCalledTimes(1);
    server.events.removeAllListeners();
  });
});
