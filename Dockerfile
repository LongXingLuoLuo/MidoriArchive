FROM oven/bun:1-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM oven/bun:1-alpine AS prod-deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile

FROM oven/bun:1-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json bun.lock index.html vite.config.ts tsconfig*.json ./
COPY public ./public
COPY src ./src
RUN bun run build

FROM oven/bun:1-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3080 DATA_DIR=/app/data
COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --chown=bun:bun package.json ./
COPY --from=build --chown=bun:bun /app/dist/client ./dist/client
COPY --chown=bun:bun src/server ./src/server
COPY --chown=bun:bun src/shared ./src/shared
COPY --chown=bun:bun src/config ./src/config
COPY --chown=bun:bun drizzle ./drizzle
RUN mkdir -p /app/data && chown -R bun:bun /app/data && chmod -R a+rX /app/src /app/drizzle /app/dist /app/package.json
USER bun
EXPOSE 3080
CMD ["bun", "run", "src/server/index.ts"]
