# The Reflection Diary as one container: the API and the built React
# interface, served by the same Node process (src/server.js).
#
#   docker build -t reflection-diary .
#   docker run -p 3000:3000 -e JWT_SECRET=... reflection-diary
#
# Two stages. The first installs every dependency and builds the interface
# into dist/; the second keeps only what runs: production dependencies, the
# server code, dist/ and the docs. No compiler, no test files, no .env.
# See docs/operations.md.

ARG NODE_VERSION=22

# --- 1. build ---------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app

# Dependencies first: this layer is reused until package-lock.json changes.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund

# --- 2. run -----------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS run
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_FILE=/app/data/db.json
WORKDIR /app

COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/supabase ./supabase
COPY --from=build --chown=node:node /app/docs ./docs
COPY --from=build --chown=node:node /app/dist ./dist

# The memory driver's data file lives here; mount a volume on it to keep it.
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]

# Not root: the image's own unprivileged user.
USER node
EXPOSE 3000

# Liveness: the process answers. (Readiness, the database too, is
# /api/ready, which the monitoring watches; see docs/operations.md.)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

# node itself as the command (not npm), so SIGTERM from `docker stop` reaches
# the server and it shuts down cleanly. Run with --init (compose: init: true)
# so a crashed process is reaped and the restart policy starts a new one.
CMD ["node", "src/server.js"]
