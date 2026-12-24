import path from "node:path";
import type { NextConfig } from "next";

/**
 * Live mode on a host such as Vercel: the browser calls /api/... on the web
 * app's own domain, and this rewrite forwards it to the FastAPI backend. So
 * the refresh cookie stays first-party, and the backend address never reaches
 * the browser. BACKEND_URL is server-only (no NEXT_PUBLIC_ prefix), e.g.
 * https://secure-vision-api.onrender.com. Not set (mock mode, local
 * development): no rewrite.
 */
function backendRewrites(backendUrl: string | undefined) {
  const backend = backendUrl?.trim().replace(/\/+$/, "");
  if (!backend) return [];
  if (!/^https?:\/\/[^/]+$/.test(backend)) {
    throw new Error("BACKEND_URL must be the backend's address only, e.g. https://secure-vision-api.onrender.com");
  }
  return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
}

const nextConfig: NextConfig = {
  // Only web/Dockerfile sets NEXT_OUTPUT: a small self-contained server for the image.
  // Vercel and local builds keep the normal output.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  cacheComponents: true,
  partialPrefetching: true,
  // Hide the "N" development button in the corner. Compile and runtime errors
  // still pop up in dev, and still go to the browser console and the terminal.
  devIndicators: false,
  async rewrites() {
    return backendRewrites(process.env.BACKEND_URL);
  },
  turbopack: {
    // Pin the project root to /web so stray lockfiles in parent folders are ignored.
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
