FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm run build

FROM base AS production
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3333
ENV ERASER_DB_PATH=/data/db.sqlite3
ENV ERASER_EMBEDDED_WORKER=true

RUN mkdir -p /data && chown -R node:node /data /app
COPY --from=build --chown=node:node /app/build ./
COPY --chown=node:node pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile

USER node
EXPOSE 3333
CMD ["sh", "-c", "node ace.js migration:run --force && node ace.js db:seed && exec node bin/server.js"]
