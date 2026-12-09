"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import type { Camera } from "@/lib/api/types";
import { RelativeTime } from "@/components/ui/relative-time";
import { errorMessage } from "@/lib/format";
import { CameraTestBadge } from "./camera-parts";

/**
 * CM-03: ask the on-premises machine to test the camera. The camera query
 * polls while the result is pending (see CameraDetail).
 */
export function CameraTestPanel({ camera }: { camera: Camera }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const test = camera.last_test;
  const pending = test?.status === "pending";

  const start = useMutation({
    mutationFn: () => camerasApi.test(camera.id),
    onMutate: () => setError(null),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["cameras", camera.id], updated);
      await queryClient.invalidateQueries({ queryKey: ["cameras"], exact: false });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Card>
      <h2 className="text-lg font-semibold">Connection test</h2>
      <p className="mt-1 text-sm text-text-muted">
        The machine at your home tries to open the camera stream and reports back. Video is not
        sent to the cloud.
      </p>
      <div className="mt-4 space-y-3 text-sm" aria-live="polite">
        <div className="flex items-center gap-2">
          <span className="text-text-muted">Status:</span>
          <CameraTestBadge test={test} />
        </div>
        {test && (
          <>
            <p>{test.message}</p>
            <p className="text-xs text-text-muted">
              Requested <RelativeTime iso={test.requested_at} />
              {test.completed_at && (
                <>
                  {" "}
                  · finished <RelativeTime iso={test.completed_at} />
                </>
              )}
            </p>
          </>
        )}
      </div>
      {error && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}
      <Button className="mt-4" onClick={() => start.mutate()} loading={start.isPending || pending}>
        {pending ? "Testing…" : test ? "Test again" : "Test connection"}
      </Button>
    </Card>
  );
}
