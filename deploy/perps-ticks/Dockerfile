# The signed ticks for Trade's 40 markets, as one file that deploy/up.sh built. Nothing is installed or compiled here.
FROM node:24-alpine
COPY perps-ticks.mjs /app/perps-ticks.mjs
USER node
ENV NODE_ENV=production PERPS_KEYS=/keys/reporters.json STATE=/state PORT=5265
EXPOSE 5265
# only whether it answers: Traefik drops an unhealthy container, and /health is where a missing price is explained
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD nc -z 127.0.0.1 5265
CMD ["node", "--max-old-space-size=96", "/app/perps-ticks.mjs"]
