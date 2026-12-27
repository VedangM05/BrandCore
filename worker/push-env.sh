#!/bin/bash
# Copies the settings the image worker needs from .env to its AWS Lambda
# function, without printing them. Run from the repo root after changing one:
#   bash worker/push-env.sh
set -euo pipefail
umask 077 # the temporary file holds secrets: only you can read it, and it's deleted on exit
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
python3 - > "$tmp" <<'PY'
import json, sys
keys = ["DATABASE_URL", "CLOUDINARY_URL", "GROQ_API_KEY", "GEMINI_API_KEY", "IMAGE_WORKER_TOKEN"]
optional = ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "VECTORIZER_URL", "VECTORIZER_TOKEN"]
env = {}
for line in open(".env"):
    k, sep, v = line.strip().partition("=")
    if sep and k in keys + optional and v:
        env[k] = v.strip("\"'")
missing = [k for k in keys if k not in env]
if missing:
    sys.exit("Missing from .env: " + ", ".join(missing))
print(json.dumps({"FunctionName": "brandcore-worker", "Environment": {"Variables": env}}))
print("Copying: " + ", ".join(env), file=sys.stderr)
PY
aws lambda update-function-configuration --region us-east-1 --cli-input-json "file://$tmp" --query LastUpdateStatus --output text
