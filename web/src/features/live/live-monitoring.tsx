"use client";

import { useState } from "react";
import { LiveGrid, type GridLayout } from "./live-grid";

/** Live monitoring page. The layout is kept in memory for now. */
export function LiveMonitoring() {
  const [layout, setLayout] = useState<GridLayout>("2x2");
  return <LiveGrid layout={layout} onLayoutChange={setLayout} />;
}
