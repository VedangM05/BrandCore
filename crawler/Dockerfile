# Standalone crawler service - deploy this to Railway/Render/Fly (anywhere
# that can run Python + a headless browser), separate from the main app on
# Vercel. Build context must be the repo root, e.g.:
#   docker build -f crawler/Dockerfile -t brandcore-crawler .
FROM python:3.12-slim-bookworm

WORKDIR /app

COPY requirements.txt ./
RUN python3 -m venv .venv \
    && .venv/bin/pip install --no-cache-dir --upgrade pip \
    && .venv/bin/pip install --no-cache-dir -r requirements.txt \
    && .venv/bin/python -m playwright install --with-deps chromium

COPY src/services/crawl_agent.py ./
COPY crawler/server.py ./

EXPOSE 8000
CMD ["python3", "server.py"]
