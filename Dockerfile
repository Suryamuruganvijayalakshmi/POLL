FROM node:20-alpine

WORKDIR /app

# Copy application files (zero external npm dependencies needed)
COPY package.json server.js ./
COPY public ./public
COPY scripts ./scripts

# Persistent data directory (mount a volume here in production)
RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV TRUST_PROXY=true

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["node", "server.js"]
