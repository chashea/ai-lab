#!/bin/zsh
set -eu
cd "${0:A:h}"
origin=$(sed -n 's/^OFFICE_SITE_ORIGIN=//p' .env.local | head -1)
if [[ "$origin" != https://*.chatgpt.site ]]; then
  echo 'Set OFFICE_SITE_ORIGIN in the private office configuration.'
  exit 1
fi
if curl --silent --fail --max-time 2 -H "Origin: $origin" -H 'X-Shea-Office: 1' -H 'Content-Type: application/json' -d '{"action":"list"}' http://127.0.0.1:3100/api/site >/dev/null; then
  echo 'Local office is running.'
  open "$origin"
  exit 0
fi
runtime=$(command -v node || true)
if [[ -z "$runtime" ]]; then
  runtime='/Applications/ChatGPT.app/Contents/Resources/node'
fi
if [[ ! -x "$runtime" ]]; then
  echo 'Install Node.js 24 to run the local office.'
  exit 1
fi
echo 'Keep this window open while using the dashboard. Press Control-C to stop.'
(
  for attempt in {1..30}; do
    if curl --silent --fail --max-time 2 -H "Origin: $origin" -H 'X-Shea-Office: 1' -H 'Content-Type: application/json' -d '{"action":"list"}' http://127.0.0.1:3100/api/site >/dev/null; then
      open "$origin"
      exit 0
    fi
    sleep 1
  done
) &
exec "$runtime" --env-file=.env.local server.mjs
