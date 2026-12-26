# syntax=docker/dockerfile:1

FROM node:22.23.1-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.21.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages ./packages
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build

FROM node:22.23.1-alpine AS runtime
ENV NODE_ENV=production \
    ELECANVS_HOST=0.0.0.0 \
    ELECANVS_PORT=5190
WORKDIR /app
RUN addgroup -S -g 10001 elecanvs \
    && adduser -S -D -H -u 10001 -G elecanvs elecanvs \
    && mkdir -p /app/projects \
    && chown -R elecanvs:elecanvs /app
COPY --from=build --chown=elecanvs:elecanvs /app/packages/editor/dist ./dist
COPY --chown=elecanvs:elecanvs scripts/standalone-server.mjs ./server.mjs
COPY --chown=elecanvs:elecanvs LICENSE ./LICENSE
USER elecanvs
EXPOSE 5190
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.ELECANVS_PORT||5190)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs", "--no-open", "--projects-dir", "/app/projects"]
