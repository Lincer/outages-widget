#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(dirname -- "$SCRIPT_DIR")
SOURCE="$PROJECT_DIR/Outages.js"
DESTINATION="$HOME/Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents/Outages.js"
DESTINATION_DIR=$(dirname -- "$DESTINATION")

if [ ! -f "$SOURCE" ]; then
  printf 'Source file not found: %s\n' "$SOURCE" >&2
  exit 1
fi

if [ ! -d "$DESTINATION_DIR" ]; then
  printf 'Scriptable Documents folder not found: %s\n' "$DESTINATION_DIR" >&2
  exit 1
fi

cp "$SOURCE" "$DESTINATION"
printf 'Deployed %s to %s\n' "$SOURCE" "$DESTINATION"
