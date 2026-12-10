import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Hide the "N" development button in the corner. Compile and runtime errors
  // still pop up in dev, and still go to the browser console and the terminal.
  devIndicators: false,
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
