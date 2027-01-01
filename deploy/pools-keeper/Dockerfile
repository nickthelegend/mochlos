# The keeper of Trade with a pool for each market: the same program as trade-keeper, as one file that deploy/up.sh built.
FROM node:24-alpine
COPY trade-keeper.mjs /app/trade-keeper.mjs
USER node
ENV NODE_ENV=production TRADE_KEEPER_KEYS=/keys/trade-keeper.json TRADE=trade_pools TICKS=http://mochlos-perps-ticks:5265/perps/pools/ticks PORT=5264
EXPOSE 5264
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD nc -z 127.0.0.1 5264
CMD ["node", "--max-old-space-size=80", "/app/trade-keeper.mjs"]
