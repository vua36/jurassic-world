FROM node:22-bookworm-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.18.0 --activate

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["sh", "-c", "pnpm exec vite preview --config scripts/manus-game-assets/vite.config.mjs --host 0.0.0.0 --port ${PORT:-3000}"]
