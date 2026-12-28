#!/bin/sh
cd "$(dirname "$0")" || exit 1
# Programs opened from the desktop often miss the folders a terminal knows.
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.volta/bin"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh"; fi
if ! command -v node >/dev/null 2>&1; then
  echo "Meet Teammate needs Node.js 20 or newer. Get it from https://nodejs.org, then open this file again."
  [ -t 0 ] && read -r _
  exit 1
fi
exec node app/bin/teammate.mjs "$@"
