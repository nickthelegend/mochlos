# The signed ticks for Trade, as one file that deploy/up.sh built. Nothing is installed or compiled here.
FROM node:24-alpine
COPY ticks.mjs /app/ticks.mjs
USER node
ENV NODE_ENV=production STOCK_KEYS=/keys/reporter.json PORT=5263
EXPOSE 5263
# only whether it answers: Traefik drops an unhealthy container, and /health is where a missing price is explained
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD nc -z 127.0.0.1 5263
CMD ["node", "--max-old-space-size=64", "/app/ticks.mjs"]
