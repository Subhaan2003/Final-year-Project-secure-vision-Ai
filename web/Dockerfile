# Secure Vision AI web app (Next.js) for hosting in a container, e.g. Azure Container Apps.
# Vercel does not use this file.
#
# The three build arguments are public settings, never secrets: they are fixed
# in the image during the build, so build a new image to change them.

FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM node:24-slim AS build
WORKDIR /app
# "mock" (demo data in the browser) or "live" (the FastAPI backend).
ARG NEXT_PUBLIC_API_MODE=mock
# Live mode: this web app's public address, e.g. https://web.example.com
ARG NEXT_PUBLIC_SITE_URL=
# Live mode: the backend's public address, without /api at the end. Needed now, because
# the /api rewrite in next.config.ts is fixed during the build. Not sent to the browser.
ARG BACKEND_URL=
ENV NEXT_PUBLIC_API_MODE=$NEXT_PUBLIC_API_MODE \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    BACKEND_URL=$BACKEND_URL \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN if [ "$NEXT_PUBLIC_API_MODE" = "live" ] && { [ -z "$BACKEND_URL" ] || [ -z "$NEXT_PUBLIC_SITE_URL" ]; }; then \
      echo "Live mode needs the build arguments BACKEND_URL and NEXT_PUBLIC_SITE_URL." >&2; exit 1; \
    fi
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
# HOSTNAME is set here, not with ENV: container hosts set it to the container's own name.
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 exec node server.js"]
