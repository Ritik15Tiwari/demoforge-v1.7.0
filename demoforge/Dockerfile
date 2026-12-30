FROM node:20-bookworm-slim
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

# Chromium + all system libraries it needs
RUN npx playwright install --with-deps chromium

# Pre-download Cloudflare's deploy tool so the first deploy is fast
RUN npx --yes wrangler@4 --version || true

COPY . .
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
