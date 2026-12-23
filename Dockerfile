# syntax=docker/dockerfile:1.7
# MilSimLab API — multi-stage build for Railway.
#
# Stage 1 (builder): install all deps, run prisma generate via postinstall,
# compile TypeScript to dist/.
# Stage 2 (runtime): copy compiled artifacts + node_modules from builder,
# slim image, run pending migrations then start the server.

# ---------- builder ----------
FROM node:24-alpine AS builder

WORKDIR /app

# Prisma's query engine needs OpenSSL at runtime; alpine ships a minimal libc.
RUN apk add --no-cache openssl

# package.json's `postinstall` runs `prisma generate`, so the schema must be
# present before `npm ci`. tsconfig.json must ALSO be present first: the
# prisma-client generator reads it to decide whether generated imports use
# `.js` or `.ts` extensions. Without it the client emits `./enums.ts`-style
# specifiers that plain `node` can't resolve at runtime.
COPY package.json package-lock.json* ./
COPY prisma ./prisma
COPY tsconfig.json ./
RUN npm ci

# Now bring in source and build.
COPY src ./src
RUN npm run build

# ---------- runtime ----------
FROM node:24-alpine AS runtime

WORKDIR /app

RUN apk add --no-cache openssl

ENV NODE_ENV=production

# Carry over only what's needed to actually run the server. We deliberately
# do NOT re-install — node_modules from the builder already has the
# generated Prisma client and is identical to what would be produced here.
# prisma.config.ts holds the datasource URL (env DATABASE_URL) — `prisma
# migrate deploy` reads it on boot, so it must be in the runtime image.
COPY package.json package-lock.json* ./
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/generated ./generated

# Railway injects $PORT but we have a fixed default for local docker run.
EXPOSE 3001

RUN chown -R 1000:1000 /app
USER 1000

# Apply any pending migrations (idempotent — Prisma tracks state in
# _prisma_migrations) then start. If migrations fail the container exits
# loudly rather than starting against a wrong schema.
CMD ["sh", "-c", "npx prisma migrate deploy && node -r @aikidosec/firewall/instrument dist/src/main.js"]
