# Stage 1: Build the Vite + React + PWA frontend bundle
FROM node:22.22.0-bookworm-slim AS builder

WORKDIR /app

# Install exact locked dependencies reproducibly from package-lock.json
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Copy project source and compile dist/
COPY . .
RUN npm run build

# Stage 2: Lean production runtime (Node 22.22.0 native TypeScript execution)
FROM node:22.22.0-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV TRUST_PROXY=1

# Install only production dependencies from the same package-lock.json
# so build and runtime stages use identical resolved dependency versions
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
  && npm cache clean --force

# Copy built frontend and server runtime modules with non-root ownership
# (.dockerignore already excludes **/*.test.ts so src/lib stays lean and never misses shared server helpers)
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/src/server ./src/server
COPY --from=builder --chown=node:node /app/src/engine ./src/engine
COPY --from=builder --chown=node:node /app/src/lib ./src/lib

# Ensure non-root runtime user can read all app files, node_modules, and write local SQLite fallback DB
RUN mkdir -p /app/data && chown -R node:node /app
USER node

# Fail Docker builds immediately if any server-side module or transitive import is missing under Node 22
RUN node --input-type=module -e "await Promise.all(['./src/engine/index.ts','./src/lib/tableEmojis.ts','./src/server/db.ts','./src/server/profileStore.ts','./src/server/wsHandler.ts','./src/server/assetLinks.ts','./src/server/inviteMetadata.ts'].map((m) => import(m)))"

# Documentation hint only: explicitly configure Northflank/Render public HTTP(S) ingress target port as 3000
EXPOSE 3000

# Exec form ensures node is PID 1 and receives SIGTERM directly for graceful shutdown
CMD ["node", "server.ts"]
