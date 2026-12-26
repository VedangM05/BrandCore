# AWS Lambda (arm64) image for src/worker.ts. Build from the repo root:
#   docker build --provenance=false -f worker/Dockerfile -t brandcore-worker .
# (Lambda rejects the multi-part image format that provenance adds)
FROM public.ecr.aws/lambda/nodejs:22 AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src src
RUN npx tsc

FROM public.ecr.aws/lambda/nodejs:22
# Arial-compatible font for the headline drawn onto images (composite.service.ts).
RUN dnf install -y fontconfig liberation-sans-fonts && dnf clean all
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /var/task/dist dist
ENV NODE_ENV=production HOME=/tmp
CMD ["dist/src/worker.handler"]
