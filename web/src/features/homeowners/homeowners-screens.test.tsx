import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getDb } from "@/mocks/db";
import { nav, setUrl } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { HomeownerDetail } from "./homeowner-detail";
import { HomeownersList } from "./homeowners-list";
import { NewHomeowner } from "./new-homeowner";

const rows = () => screen.getAllByRole("row").slice(1);

describe("Homeowners list (UP-02)", () => {
  it("lists Homeowners with status badges", async () => {
    await renderSignedIn("usr_admin", <HomeownersList />);
    expect(await screen.findByRole("link", { name: "Ayesha Khan" })).toHaveAttribute(
      "href",
      "/admin/homeowners/usr_ayesha",
    );
    expect(rows()).toHaveLength(3);
    const sara = rows().find((r) => within(r).queryByText("Sara Malik"))!;
    expect(within(sara).getByText("Deactivated")).toBeInTheDocument();
    const bilal = rows().find((r) => within(r).queryByText("Bilal Ahmed"))!;
    expect(within(bilal).getByText("2FA")).toBeInTheDocument();
  });

  it("searches and filters by status", async () => {
    const { user } = await renderSignedIn("usr_admin", <HomeownersList />);
    await screen.findByText("Ayesha Khan");
    await user.type(screen.getByLabelText("Search"), "sara");
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.getByText("Sara Malik")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search"));
    await user.selectOptions(screen.getByLabelText("Status"), "active");
    await waitFor(() => expect(rows()).toHaveLength(2));
    await user.type(screen.getByLabelText("Search"), "nobody-matches");
    expect(await screen.findByText("No Homeowners match your filters.")).toBeInTheDocument();
  });
});

describe("Add Homeowner (UP-02)", () => {
  it("validates the form", async () => {
    const { user } = await renderSignedIn("usr_admin", <NewHomeowner />);
    await user.click(screen.getByRole("button", { name: "Create Homeowner" }));
    expect(await screen.findByText("Enter the full name (at least 2 characters).")).toBeInTheDocument();
    expect(screen.getByText("Enter an email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter a phone number.")).toBeInTheDocument();
  });

  it("shows the API's duplicate-email error on the email field", async () => {
    const { user } = await renderSignedIn("usr_admin", <NewHomeowner />);
    await user.type(screen.getByLabelText("Full name"), "Another Ayesha");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Phone"), "+92 300 0000000");
    await user.click(screen.getByRole("button", { name: "Create Homeowner" }));
    expect(await screen.findByText("An account with this email already exists.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });

  it("creates the Homeowner, emails a link and opens the new account", async () => {
    const { user } = await renderSignedIn("usr_admin", <NewHomeowner />);
    await user.type(screen.getByLabelText("Full name"), "Usman Tariq");
    await user.type(screen.getByLabelText("Email"), "usman@example.com");
    await user.type(screen.getByLabelText("Phone"), "+92 301 2223334");
    await user.click(screen.getByRole("button", { name: "Create Homeowner" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const created = getDb().users.find((u) => u.email === "usman@example.com")!;
    expect(nav.push).toHaveBeenCalledWith(`/admin/homeowners/${created.id}?created=1`);
    expect(created.status).toBe("invited");
    expect(getDb().emails[0].to).toBe("usman@example.com");
  });
});

describe("Homeowner detail (UP-02)", () => {
  it("shows details and the audit trail; edits are saved and audited", async () => {
    nav.params = { id: "usr_ayesha" };
    const { user } = await renderSignedIn("usr_admin", <HomeownerDetail />);
    expect(await screen.findByRole("heading", { name: "Ayesha Khan" })).toBeInTheDocument();
    expect(screen.getByText("No audit entries yet.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit details" }));
    const phone = screen.getByLabelText("Phone");
    await user.clear(phone);
    await user.type(phone, "+92 300 7654321");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(screen.getByText("+92 300 7654321")).toBeInTheDocument();
    expect(await screen.findByText("Phone: +92 300 1234567 → +92 300 7654321")).toBeInTheDocument();
    expect(screen.getByText("Updated Homeowner")).toBeInTheDocument();
  });

  it("deactivates after confirmation", async () => {
    nav.params = { id: "usr_ayesha" };
    const { user } = await renderSignedIn("usr_admin", <HomeownerDetail />);
    await user.click(await screen.findByRole("button", { name: "Deactivate account" }));
    const dialog = screen.getByRole("dialog", { name: "Deactivate Ayesha Khan?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getDb().users.find((u) => u.id === "usr_ayesha")!.status).toBe("active");

    await user.click(screen.getByRole("button", { name: "Deactivate account" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Deactivate" }));
    expect(await screen.findByText(/Account deactivated/)).toBeInTheDocument();
    expect(getDb().users.find((u) => u.id === "usr_ayesha")!.status).toBe("deactivated");
    expect(screen.getByText("This account is deactivated. The Homeowner cannot sign in.")).toBeInTheDocument();
  });

  it("offers to resend the set-password link to invited Homeowners", async () => {
    const ayesha = getDb().users.find((u) => u.id === "usr_ayesha")!;
    ayesha.status = "invited";
    ayesha.password = null;
    nav.params = { id: "usr_ayesha" };
    setUrl("/admin/homeowners/usr_ayesha?created=1");
    const { user } = await renderSignedIn("usr_admin", <HomeownerDetail />);
    expect(await screen.findByText(/Homeowner created/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Resend set-password link" }));
    expect(await screen.findByText("A new set-password link has been emailed.")).toBeInTheDocument();
    expect(getDb().emails[0].to).toBe("ayesha@example.com");
  });

  it("explains an unknown id", async () => {
    nav.params = { id: "usr_nope" };
    await renderSignedIn("usr_admin", <HomeownerDetail />);
    expect(await screen.findByText("Homeowner not found")).toBeInTheDocument();
  });
});
