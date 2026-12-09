"use client";

import { readyFetch } from "@/lib/api/ready";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { apiUrl } from "@/lib/config";

interface SimCamera {
  id: string;
  name: string;
  owner: string;
  health: "ok" | "no_response" | "auth_failed";
  override: "ok" | "no_response" | "auth_failed" | null;
}

async function fetchSimCameras(): Promise<SimCamera[]> {
  const res = await readyFetch(apiUrl("/__mock/cameras"));
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return ((await res.json()) as { items: SimCamera[] }).items;
}

/**
 * Mock tools: make a camera unreachable, reject its password or bring it
 * back, as the on-premises machine would report (CM-04, CM-10, LM-05).
 */
export function CameraSimulation() {
  const queryClient = useQueryClient();
  const cameras = useQuery({ queryKey: ["mock-cameras"], queryFn: fetchSimCameras });

  async function simulate(id: string, value: string) {
    await readyFetch(apiUrl(`/__mock/cameras/${id}/simulate`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ health: value === "auto" ? null : value }),
    });
    await queryClient.invalidateQueries({ queryKey: ["mock-cameras"] });
    await queryClient.invalidateQueries({ queryKey: ["cameras"] });
  }

  async function interrupt(id: string) {
    await readyFetch(apiUrl(`/__mock/cameras/${id}/interrupt`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seconds: 6 }),
    });
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Camera simulation</h2>
      <p className="mt-1 text-sm text-text-muted">
        Stands in for the on-premises machine. Camera screens pick up a change within 10 seconds; live feeds within 2 seconds. &ldquo;Interrupt&rdquo; drops a live stream briefly to show reconnection.
      </p>
      <ul className="mt-4 divide-y divide-border">
        {cameras.data?.map((c) => (
          <li key={c.id} className="flex flex-wrap items-end justify-between gap-3 py-3">
            <div className="text-sm">
              <p className="font-medium">{c.name}</p>
              <p className="text-xs text-text-muted">{c.owner}</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
            <Button variant="secondary" onClick={() => interrupt(c.id)} aria-label={`Interrupt the stream of ${c.name} for 6 seconds`}>
              Interrupt 6 s
            </Button>
            <SelectField
              label={`Simulated state for ${c.name}`}
              className="w-64 [&_label]:sr-only"
              value={c.override ?? "auto"}
              onChange={(e) => simulate(c.id, e.target.value)}
            >
              <option value="auto">Follow demo rules ({c.health === "ok" ? "online" : c.health.replace("_", " ")})</option>
              <option value="ok">Online</option>
              <option value="no_response">Offline: no response</option>
              <option value="auth_failed">Error: wrong password</option>
            </SelectField>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
