#!/usr/bin/env bash
# Claude Code PreToolUse hook (Edit|Write|MultiEdit|NotebookEdit). See guard-protected.ts.
# Exit 2 = blocked, with the reason on stderr for Claude to read.
here="$(cd "$(dirname "$0")" && pwd)"
exec node --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$here/guard-protected.ts"
