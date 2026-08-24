# Long-running generation worker (src/worker.ts) - deploy to Railway/Render/
# Fly, wherever a persistent process without Vercel's serverless duration
# limit can run. Build context must be the repo root, e.g.:
#   docker build -f worker/Dockerfile -t brandcore-worker .
#
# No Python/Playwright here (unlike the root Dockerfile) - this worker only
# runs the image generation + Brand QA pipeline (photoshoot.service.ts),
# which is pure Node; it never touches crawl_agent.py. No frontend build
# either - this process has no HTTP/static-serving role at all.
FROM node:20-bookworm

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ENV NODE_ENV=production
CMD ["npx", "tsx", "src/worker.ts"]
