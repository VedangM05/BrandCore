#!/bin/bash
# Builds and releases one AWS Lambda function, if its code changed:
#   bash scripts/deploy-lambda.sh worker      (or crawler)
# The image tag is a hash of the committed files that go into it, so running
# this again, or after an unrelated commit, does nothing. If the new version
# doesn't start, the previous one is put back.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=""

# What goes into each image, and what its URL answers without a token.
case "${1:-}" in
  worker)  inputs=(worker/Dockerfile package.json package-lock.json tsconfig.json src); path=/; expect=401 ;;
  crawler) inputs=(crawler/Dockerfile crawler/server.py requirements.txt src/services/crawl_agent.py); path=/health; expect=200 ;;
  *) echo "usage: $0 worker|crawler" >&2; exit 2 ;;
esac
fn=brandcore-$1
if [ -n "$(git status --porcelain -- "${inputs[@]}")" ]; then
  echo "Commit your changes to $1 first: the image is tagged by commit content." >&2; exit 1
fi

tag=src-$(git ls-tree -r HEAD -- "${inputs[@]}" | grep -v 'src/frontend/' | git hash-object --stdin | cut -c1-16)
account=$(aws sts get-caller-identity --query Account --output text)
registry=$account.dkr.ecr.$AWS_REGION.amazonaws.com
image=$registry/$fn:$tag
previous=$(aws lambda get-function --function-name "$fn" --query Code.ImageUri --output text)
if [ "$previous" = "$image" ]; then echo "$fn is already running $tag"; exit 0; fi

if ! aws ecr describe-images --repository-name "$fn" --image-ids imageTag="$tag" >/dev/null 2>&1; then
  aws ecr get-login-password | docker login --username AWS --password-stdin "$registry"
  docker build --platform linux/arm64 --provenance=false -f "$1/Dockerfile" -t "$image" .
  docker push "$image"
fi

release() {
  aws lambda update-function-code --function-name "$fn" --image-uri "$1" --query LastUpdateStatus --output text
  aws lambda wait function-updated-v2 --function-name "$fn"
}
url=$(aws lambda get-function-url-config --function-name "$fn" --query FunctionUrl --output text)
starts() {
  for _ in 1 2 3 4; do
    code=$(curl -s -o /dev/null -m 60 -w '%{http_code}' "${url%/}$path") || true
    [ "$code" = "$expect" ] && return 0
    echo "$fn answered $code, expected $expect"; sleep 5
  done
  return 1
}
if release "$image" && starts; then echo "Released $fn $tag"; exit 0; fi
echo "::error::$fn $tag did not start, going back to $previous"
release "$previous"
exit 1
