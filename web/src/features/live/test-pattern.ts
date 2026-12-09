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
  _label: string,
  timeMs: number,
): void {
  // Flat grey bars (no colour bars, no gradients) over the full frame.
  const barWidth = width / SHADES.length;
  SHADES.forEach((shade, i) => {
    ctx.fillStyle = shade;
    ctx.fillRect(i * barWidth, 0, barWidth + 1, height);
  });

  // Moving teal line shows the feed is updating.
  const x = ((timeMs / 20) % (width + 40)) - 20;
  ctx.fillStyle = "#14958f";
  ctx.fillRect(x, 0, 6, height);

  // Centred label; the tile's own caption shows the camera name and time.
  const text = "MOCK TEST PATTERN — not a camera feed";
  ctx.font = `600 ${Math.round(height * 0.055)}px sans-serif`;
  const w = ctx.measureText(text).width;
  const boxH = height * 0.12;
  ctx.fillStyle = "rgba(11, 12, 14, 0.85)";
  ctx.fillRect((width - w) / 2 - 16, height * 0.4, w + 32, boxH);
  ctx.fillStyle = "#edeef0";
  ctx.textBaseline = "middle";
  ctx.fillText(text, (width - w) / 2, height * 0.4 + boxH / 2);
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
