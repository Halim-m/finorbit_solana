# FinScope API: bağlam repo kökü (docker build -f apps/api/Dockerfile .)
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc turbo.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/admin ./apps/admin
RUN pnpm install --frozen-lockfile --filter "@finscope/api..."
RUN pnpm --filter "@finscope/api..." run build
RUN pnpm install --frozen-lockfile --filter "@finscope/admin..." && pnpm --filter "@finscope/admin" run build
RUN pnpm --filter @finscope/api deploy --prod --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --from=build --chown=node:node /repo/apps/admin/dist ./console
ENV CONSOLE_DIR=/app/console
USER node
EXPOSE 8000
# Göçler imajla gelir ama açılışta koşmaz: yayında tek seferlik `node dist/migrate.js`
CMD ["node", "dist/main.js"]
