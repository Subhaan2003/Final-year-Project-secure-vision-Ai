import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { authenticate, issueAccessToken } from "@/mocks/http";
import { nav, setUrl } from "@/test/navigation";
import { renderWithProviders, signInAs } from "@/test/render";
import { AppShell } from "./app-shell";
import { RequireAuth, RoleGuard, RoleRedirect } from "./guards";

function SignedInPage({ role }: { role: "Administrator" | "Homeowner" }) {
  return (
    <RequireAuth>
      <AppShell>
        <RoleGuard role={role}>
          <p>secret {role} content</p>
        </RoleGuard>
      </AppShell>
    </RequireAuth>
  );
}

describe("role-based routing (UP-03)", () => {
  it("sends signed-out visitors to /login with a return path", async () => {
    setUrl("/admin/settings");
    renderWithProviders(<SignedInPage role="Administrator" />);
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/admin/settings")}`),
    );
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
  });

  it("the root page sends each role to its own area", async () => {
    signInAs("usr_admin");
    const admin = renderWithProviders(<RoleRedirect />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/admin/homeowners"));
    admin.unmount();

    nav.replace.mockReset();
    signInAs("usr_ayesha");
    renderWithProviders(<RoleRedirect />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/homeowner/properties"));
  });

  it("the root page sends signed-out visitors to /login", async () => {
    renderWithProviders(<RoleRedirect />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login"));
  });

  it("shows the Administrator area and navigation to an Administrator", async () => {
    signInAs("usr_admin");
    setUrl("/admin/homeowners");
    renderWithProviders(<SignedInPage role="Administrator" />);
    expect(await screen.findByText("secret Administrator content")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Homeowners",
      "Platform settings",
      "Audit log",
    ]);
    expect(within(nav).getByRole("link", { name: "Homeowners" })).toHaveAttribute("aria-current", "page");
    // No developer banner or links to the mock tools, even in mock mode.
    expect(document.body.textContent).not.toMatch(/mock|simulat/i);
    expect(document.querySelector('a[href^="/dev/"]')).toBeNull();
  });

  it("blocks a Homeowner from the Administrator area", async () => {
    signInAs("usr_ayesha");
    renderWithProviders(<SignedInPage role="Administrator" />);
    expect(await screen.findByText("You do not have access to this page")).toBeInTheDocument();
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your home page" })).toHaveAttribute(
      "href",
      "/homeowner/properties",
    );
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(within(main).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Live monitoring",
      "Events",
      "Cameras",
      "Properties",
      "Zones",
      "AI settings",
    ]);
  });

  it("blocks an Administrator from the Homeowner area", async () => {
    signInAs("usr_admin");
    renderWithProviders(<SignedInPage role="Homeowner" />);
    expect(await screen.findByText("You do not have access to this page")).toBeInTheDocument();
  });

  it("signing out returns to /login without a return path", async () => {
    signInAs("usr_ayesha");
    setUrl("/homeowner/properties");
    const { user } = renderWithProviders(<SignedInPage role="Homeowner" />);
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login"));
  });

  it("the API itself refuses the wrong role (the real protection)", async () => {
    const ayesha = getDb().users.find((u) => u.id === "usr_ayesha")!;
    const { access_token } = issueAccessToken(ayesha);
    const request = new Request(apiUrl("/anything"), {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    const asAdmin = authenticate(request, "Administrator");
    expect(asAdmin).toBeInstanceOf(Response);
    expect((asAdmin as Response).status).toBe(403);
    expect(authenticate(request, "Homeowner")).toMatchObject({ id: "usr_ayesha" });
    expect((authenticate(new Request(apiUrl("/x")), "Homeowner") as Response).status).toBe(401);
  });
});
