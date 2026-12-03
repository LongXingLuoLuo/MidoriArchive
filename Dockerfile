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
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY --from=build /app/dist/client ./dist/client
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY src/config ./src/config
COPY drizzle ./drizzle
RUN mkdir -p /app/data && chown bun:bun /app/data
USER bun
EXPOSE 3080
CMD ["bun", "run", "src/server/index.ts"]
