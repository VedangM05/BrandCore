# Standalone crawler service, separate from the main app on Vercel. Runs on
# AWS Lambda (arm64), or as a normal container anywhere else. Build from the
# repo root:
#   docker build --provenance=false -f crawler/Dockerfile -t brandcore-crawler .
# (Lambda rejects the multi-part image format that provenance adds)
# On Lambda, also set CRAWLER_BROWSER_ARGS="--single-process --no-zygote":
# Chromium crashes there without it.
FROM python:3.12-slim-bookworm

# Lets server.py run on Lambda unchanged; does nothing outside Lambda.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:0.9.1 /lambda-adapter /opt/extensions/lambda-adapter
ENV AWS_LWA_PORT=8000 AWS_LWA_READINESS_CHECK_PATH=/health

WORKDIR /app

# Outside the home folder, which on Lambda has to be /tmp (all else is read-only).
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY requirements.txt ./
RUN python3 -m venv .venv \
    && .venv/bin/pip install --no-cache-dir --upgrade pip \
    && .venv/bin/pip install --no-cache-dir -r requirements.txt \
    && .venv/bin/python -m playwright install --with-deps chromium

COPY src/services/crawl_agent.py ./
COPY crawler/server.py ./

ENV HOME=/tmp
EXPOSE 8000
CMD ["python3", "server.py"]
