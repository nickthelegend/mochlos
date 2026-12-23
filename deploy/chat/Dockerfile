# The chat alone, as one file that `deploy/up.sh chat` built. Nothing is installed or compiled here.
FROM node:24-alpine
COPY chat.mjs /app/chat.mjs
# the day's cost is kept here
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production MOCHLOS_HOST=0.0.0.0 MOCHLOS_PORT=5260
EXPOSE 5260
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:5260/api/agent/health
CMD ["node", "--max-old-space-size=80", "/app/chat.mjs"]
