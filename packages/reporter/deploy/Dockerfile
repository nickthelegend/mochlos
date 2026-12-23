# The three reporters, as one file that deploy/up.sh built. Nothing is installed or compiled here.
FROM node:24-alpine
COPY reporter.mjs /app/reporter.mjs
USER node
ENV NODE_ENV=production STOCK_KEYS=/keys/reporter.json
EXPOSE 5262
# only whether it answers: Traefik drops an unhealthy container, and /health is where a missing price is explained
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD nc -z 127.0.0.1 5262
CMD ["node", "--max-old-space-size=80", "/app/reporter.mjs", "--health", "5262"]
