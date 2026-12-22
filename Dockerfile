# The whole app in one container: the built web app plus the agent and keeper API on port 5190.
#   docker compose up --build        then open http://localhost:5190
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/keeper/package.json packages/keeper/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY deployments deployments
COPY packages packages
COPY apps apps
RUN pnpm build

FROM node:22-slim
WORKDIR /app
RUN corepack enable
ENV NODE_ENV=production MOCHLOS_HOST=0.0.0.0 MOCHLOS_PORT=5190
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/keeper/package.json packages/keeper/
RUN pnpm install --frozen-lockfile --prod --filter "@mochlos/keeper..." && rm -rf /root/.cache /root/.local/share/pnpm
COPY deployments deployments
COPY packages/keeper packages/keeper
COPY --from=build /app/packages/sdk/dist packages/sdk/dist
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
EXPOSE 5190
WORKDIR /app/packages/keeper
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --start-interval=1s CMD node -e "fetch('http://127.0.0.1:5190/api/agent/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/server.ts"]
