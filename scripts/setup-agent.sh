#!/usr/bin/env bash
# Install the optional local model separately from the gateway.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
venv="$HOME/.local/share/agentguard/planner"
cache="$HOME/.cache/agentguard"
mkdir -p "$cache"
"${PYTHON:-python3}" -m venv "$venv"
"$venv/bin/python" -m pip install --only-binary=:all: \
  --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu -r examples/requirements.txt
if [[ ! -e "$cache/qwen.gguf" ]]; then
  download=$(mktemp "$cache/download.XXXXXXXX")
  trap 'rm -f "$download"' EXIT
  curl --fail --location --retry 2 --output "$download" \
    https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf
  echo "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db  $download" | sha256sum --check
  mv "$download" "$cache/qwen.gguf"
fi
"$venv/bin/python" examples/local_agent.py --preview
