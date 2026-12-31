#!/usr/bin/env bash
# Submit public site URLs to IndexNow.
# Docs: https://www.indexnow.org/documentation
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEY="82f23ab95c8f92c94c9b47db10f9b92d"
KEY_FILE="$ROOT/${KEY}.txt"
HOST="4t-nexus.github.io"
KEY_LOCATION="https://4t-nexus.github.io/psychometric-ai/${KEY}.txt"
ENDPOINT="https://api.indexnow.org/indexnow"

if [[ ! -f "$KEY_FILE" ]]; then
  echo "missing IndexNow key file: $KEY_FILE" >&2
  exit 1
fi

FILE_KEY="$(tr -d '[:space:]' < "$KEY_FILE")"
if [[ "$FILE_KEY" != "$KEY" ]]; then
  echo "IndexNow key file does not match the expected key" >&2
  exit 1
fi

PAYLOAD="$(cat <<EOF
{
  "host": "${HOST}",
  "key": "${KEY}",
  "keyLocation": "${KEY_LOCATION}",
  "urlList": [
    "https://4t-nexus.github.io/psychometric-ai/",
    "https://4t-nexus.github.io/psychometric-ai/calculator/",
    "https://4t-nexus.github.io/psychometric-ai/writing-task/",
    "https://4t-nexus.github.io/psychometric-ai/no-english/",
    "https://4t-nexus.github.io/psychometric-ai/mini/",
    "https://4t-nexus.github.io/psychometric-ai/practice/",
    "https://4t-nexus.github.io/psychometric-ai/psychometric-2027-new-format/",
    "https://4t-nexus.github.io/psychometric-ai/psychometric-april-2027-dates/",
    "https://4t-nexus.github.io/psychometric-ai/psychometric-without-english/",
    "https://4t-nexus.github.io/psychometric-ai/sitemap.xml"
  ]
}
EOF
)"

HTTP_CODE="$(curl -sS -o /tmp/indexnow-response.txt -w "%{http_code}" \
  -X POST "$ENDPOINT" \
  -H "Content-Type: application/json; charset=utf-8" \
  --data "$PAYLOAD")"

echo "IndexNow HTTP ${HTTP_CODE}"
if [[ -s /tmp/indexnow-response.txt ]]; then
  cat /tmp/indexnow-response.txt
  echo
fi

if [[ "$HTTP_CODE" != "200" && "$HTTP_CODE" != "202" ]]; then
  exit 1
fi
