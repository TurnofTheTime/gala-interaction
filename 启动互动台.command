#!/bin/sh
set -eu
cd "$(dirname "$0")"
test -x .venv/bin/python || python3 -m venv .venv
.venv/bin/python -c 'import aiohttp, qrcode, PIL, openpyxl, defusedxml' 2>/dev/null || .venv/bin/python -m pip install -r requirements.txt
case "${1:-}" in
  --demo) exec .venv/bin/python -B -u -m tools.partner_demo ;;
  --photos) exec .venv/bin/python -B -u -m tools.sample_photos ;;
  *) exec .venv/bin/python -u -m gala.server --open ;;
esac
