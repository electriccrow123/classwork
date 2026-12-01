#!/usr/bin/env bash
# Start on Linux/macOS. First run creates a virtual environment and installs everything.
set -e
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
fi
exec .venv/bin/python -m copilot "$@"
