import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // Tests always run against the mock API, regardless of local .env files.
    env: {
      NEXT_PUBLIC_API_MODE: "mock",
      NEXT_PUBLIC_API_BASE_URL: "http://localhost:8000/api/v1",
    },
  },
});
