#!/usr/bin/env bash
# Build the release bundle the bentoo overlay ebuild fetches:
#   claude-agent-acp-plus-<version>-bundle.tar.gz, flat (no top-level directory),
#   holding package.json, README.md, LICENSE, dist/ and the production node_modules/.
#
# Usage: scripts/build-bundle.sh <version> [output-dir]
#   Run from the repository root after `npm run build`. Writes the tarball into
#   output-dir (default: the current directory) and prints its path.
#
# The bundle never carries the Claude CLI. The SDK's platform packages
# (@anthropic-ai/claude-agent-sdk-<platform>-<arch>) are its only optional
# dependencies, and each holds Anthropic's Claude Code binary, which is
# all-rights-reserved: redistributing it in a release asset is not ours to do.
# `--omit=optional` keeps them out, and the guard below fails the build if any
# Claude binary reaches the stage anyway (a new SDK making them regular
# dependencies, say). The adapter finds the Claude Code the user installed as
# Anthropic publishes it: CLAUDE_CODE_EXECUTABLE, then `claude` on PATH
# (src/claude-cli-path.ts).
set -euo pipefail

version="${1:?usage: build-bundle.sh <version> [output-dir]}"
out_dir="${2:-.}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || {
  echo "build-bundle: invalid version '$version'" >&2
  exit 2
}
[[ -f dist/index.js ]] || {
  echo "build-bundle: dist/index.js is missing; run npm run build first" >&2
  exit 2
}

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

cp package.json package-lock.json README.md LICENSE "$stage/"
cp -R dist "$stage/dist"
(cd "$stage" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error)
rm "$stage/package-lock.json"

# The guard: no SDK platform package, no Claude Code package, no file named
# claude/claude.exe anywhere in the stage.
leaked="$(
  cd "$stage" && find node_modules \
    \( -type d \( -name 'claude-agent-sdk-*' -o -path '*/@anthropic-ai/claude-code' \) -prune -print \) \
    -o \( -type f \( -name claude -o -name claude.exe \) -print \)
)"
if [[ -n "$leaked" ]]; then
  echo "build-bundle: the Claude CLI reached the bundle stage; refusing to build:" >&2
  printf '%s\n' "$leaked" | sed 's/^/  /' >&2
  exit 1
fi

asset="claude-agent-acp-plus-${version}-bundle.tar.gz"
mkdir -p "$out_dir"
tar -czf "$out_dir/$asset" -C "$stage" package.json README.md LICENSE dist node_modules
echo "$out_dir/$asset"
