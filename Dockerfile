FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends fonts-liberation fonts-noto-color-emoji ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir data && chown node:node data
# Emojis no padrão iOS (PNGs do pacote emoji-datasource-apple) em /app/vendor/package.
RUN mkdir -p vendor && npm pack emoji-datasource-apple@15.1.2 --pack-destination vendor --silent \
    && tar -xzf vendor/emoji-datasource-apple-15.1.2.tgz -C vendor && rm vendor/*.tgz
COPY *.mjs ./
COPY public ./public
COPY styles ./styles
USER node
ENV HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/app/data/app.sqlite
EXPOSE 3000
CMD ["node", "server.mjs"]
