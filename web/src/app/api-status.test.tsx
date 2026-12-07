import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "@/mocks/node";
import { apiUrl } from "@/lib/config";
import { renderWithProviders } from "@/test/render";
import { ApiStatus } from "./api-status";

describe("ApiStatus", () => {
  it("shows mock mode and a reachable API using the shared mock handlers", async () => {
    renderWithProviders(<ApiStatus />);
    expect(screen.getByText("mock")).toBeInTheDocument();
    expect(await screen.findByText("Reachable")).toBeInTheDocument();
  });

  it("shows the error when the API is down", async () => {
    server.use(
      http.get(apiUrl("/health"), () =>
        HttpResponse.json({ detail: "Service unavailable" }, { status: 503 }),
      ),
    );
    renderWithProviders(<ApiStatus />);
    expect(await screen.findByText("Unreachable (Service unavailable)")).toBeInTheDocument();
  });
});
