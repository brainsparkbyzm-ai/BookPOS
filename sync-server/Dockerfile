FROM node:22-alpine

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    BOOKPOS_SYNC_FILE=/data/bookpos-cloud-snapshot.json

WORKDIR /app
COPY server.mjs ./server.mjs
RUN mkdir -p /data && chown -R node:node /app /data
USER node
EXPOSE 8787
CMD ["node", "server.mjs"]
