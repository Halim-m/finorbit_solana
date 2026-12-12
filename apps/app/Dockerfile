# Finorbit web uygulaması: statik dışa aktarım, Caddy ile sunulur (docker build -f apps/app/Dockerfile .)
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc turbo.json ./
COPY packages ./packages
COPY apps/app ./apps/app
RUN pnpm install --frozen-lockfile --filter "@finscope/app..."
# paylaşılan paketlerin derlenmiş hali (contracts, chain) uygulamadan önce hazır olmalı
RUN pnpm --filter "@finscope/app^..." run build
ARG NEXT_PUBLIC_API_URL=https://solana.finorbit.app/api
ARG NEXT_PUBLIC_SOLANA_CLUSTER=devnet
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_SOLANA_CLUSTER=$NEXT_PUBLIC_SOLANA_CLUSTER
RUN pnpm --filter @finscope/app run build

FROM caddy:2-alpine
RUN apk add --no-cache libcap && setcap -r /usr/bin/caddy && apk del libcap
COPY apps/app/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/app/out /srv
USER 65534:65534
EXPOSE 8080
