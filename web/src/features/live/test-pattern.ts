/**
 * MOCK ONLY: a locally drawn test pattern that stands in for a camera feed
 * until MediaMTX exists. It is clearly labelled so nobody mistakes it for a
 * real camera. Rendered into a canvas whose stream feeds the same <video>
 * element the real WebRTC stream will use.
 */
const SHADES = ["#e6eaed", "#9aa6b1", "#6b7783", "#2c3843", "#212b35", "#182028"];

export function drawTestPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  label: string,
  timeMs: number,
): void {
  // Flat grey bars (no colour bars, no gradients).
  const barWidth = width / SHADES.length;
  SHADES.forEach((shade, i) => {
    ctx.fillStyle = shade;
    ctx.fillRect(i * barWidth, 0, barWidth + 1, height * 0.7);
  });
  ctx.fillStyle = "#0f1419";
  ctx.fillRect(0, height * 0.7, width, height * 0.3);

  // Moving teal line shows the feed is updating.
  const x = ((timeMs / 20) % (width + 40)) - 20;
  ctx.fillStyle = "#14958f";
  ctx.fillRect(x, 0, 6, height * 0.7);

  ctx.fillStyle = "#e6eaed";
  ctx.font = `600 ${Math.round(height * 0.06)}px sans-serif`;
  ctx.fillText("MOCK TEST PATTERN — not a camera feed", width * 0.04, height * 0.8);
  ctx.font = `${Math.round(height * 0.05)}px monospace`;
  ctx.fillStyle = "#9aa6b1";
  ctx.fillText(`${label} · ${new Date(timeMs).toLocaleTimeString()}`, width * 0.04, height * 0.9);
}

/** Starts drawing into a canvas and returns its stream, or null if unsupported (e.g. tests). */
export function startTestPattern(label: string): { stream: MediaStream; stop: () => void } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  if (typeof canvas.captureStream !== "function") return null;
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  let frame = 0;
  const tick = () => {
    drawTestPattern(ctx, canvas.width, canvas.height, label, Date.now());
    frame = requestAnimationFrame(tick);
  };
  tick();
  const stream = canvas.captureStream(15);
  return {
    stream,
    stop: () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
