# Our keeper alone, as one file that `deploy/up.sh keeper` built. Nothing is installed or compiled here.
FROM node:24-alpine
COPY keeper.mjs /app/keeper.mjs
USER node
ENV NODE_ENV=production
EXPOSE 5261
# only whether it answers: Traefik drops an unhealthy container, and /health is where a keeper that ran dry says so
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD nc -z 127.0.0.1 5261
CMD ["node", "--max-old-space-size=80", "/app/keeper.mjs", "--loop", "60", "--leave", "60", "--health", "5261"]
