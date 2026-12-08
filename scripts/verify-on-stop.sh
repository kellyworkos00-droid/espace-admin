#!/usr/bin/env bash
# Claude Code Stop hook: runs `npm run verify:fast` when files changed. See verify-on-stop.ts.
here="$(cd "$(dirname "$0")" && pwd)"
exec node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$here/verify-on-stop.ts"
