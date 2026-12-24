# Trade's keeper, as one file that deploy/up.sh built. Nothing is installed or compiled here.
# Not Node 26: it sends one request at a time to a server (seen on Dec 24 2026, 26.5.0), and forty orders took four times as long.
FROM node:24-alpine
COPY trade-keeper.mjs /app/trade-keeper.mjs
USER node
ENV NODE_ENV=production TRADE_KEEPER_KEYS=/keys/trade-keeper.json TICKS=http://mochlos-ticks:5263/ticks PORT=5264
EXPOSE 5264
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD nc -z 127.0.0.1 5264
CMD ["node", "--max-old-space-size=80", "/app/trade-keeper.mjs"]
