#!/usr/bin/env bash
# Build the release bundle the bentoo overlay ebuild fetches:
#   claude-agent-acp-plus-<version>-bundle.tar.gz, flat (no top-level directory),
#   holding package.json, README.md, LICENSE, sdk-pin.env, dist/ and the production
#   node_modules/ minus Anthropic's Agent SDK.
#
# Usage: scripts/build-bundle.sh <version> [output-dir]
#   Run from the repository root after `npm ci && npm run build`. Writes the tarball
#   into output-dir (default: the current directory) and prints its path.
#
# The bundle carries only freely licensed code. @anthropic-ai/claude-agent-sdk and
# its platform packages (each holding the Claude Code binary) are Anthropic's,
# all rights reserved: redistributing them in a release asset is not ours to do.
# `--omit=optional` keeps the platform packages out, the SDK is removed after the
# install, and two guards fail the build if anything proprietary is left: no
# Claude package or binary, and every package's license on an allowlist. A
# packager fetches the SDK from the npm registry at the version sdk-pin.env names
# (scripts/sdk-pin.sh) and installs Claude Code as Anthropic publishes it; the
# adapter finds it on PATH (src/claude-cli-path.ts).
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
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

bash "$here/sdk-pin.sh" >"$stage/sdk-pin.env"
cp package.json package-lock.json README.md LICENSE "$stage/"
cp -R dist "$stage/dist"
# npm prints its "added N packages" summary on stdout even at --loglevel=error,
# and stdout is reserved for the asset path that publish.yml uploads (v0.44.0).
(cd "$stage" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error) >&2
rm "$stage/package-lock.json"
rm -rf "$stage/node_modules/@anthropic-ai/claude-agent-sdk"

# Guard 1: no Agent SDK package, no Claude Code package, no file named
# claude/claude.exe anywhere in the stage.
leaked="$(
  cd "$stage" && find node_modules \
    \( -type d \( -name 'claude-agent-sdk*' -o -path '*/@anthropic-ai/claude-code' \) -prune -print \) \
    -o \( -type f \( -name claude -o -name claude.exe \) -print \)
)"
if [[ -n "$leaked" ]]; then
  echo "build-bundle: Anthropic's Agent SDK or Claude CLI reached the bundle stage; refusing to build:" >&2
  printf '%s\n' "$leaked" | sed 's/^/  /' >&2
  exit 1
fi

# Guard 2: every installed package declares a license on this allowlist. A new
# dependency under any other license stops the release until someone decides.
(cd "$stage" && node - <<'EOF')
const { readdirSync, readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const free = new Set([
  "MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD",
  "Unlicense", "CC0-1.0", "BlueOak-1.0.0", "Python-2.0",
]);
const bad = [];
const walk = (modules) => {
  if (!existsSync(modules)) return;
  for (const entry of readdirSync(modules)) {
    if (entry.startsWith(".")) continue;
    const dirs = entry.startsWith("@")
      ? readdirSync(join(modules, entry)).map((name) => join(modules, entry, name))
      : [join(modules, entry)];
    for (const dir of dirs) {
      const manifest = join(dir, "package.json");
      if (!existsSync(manifest)) continue;
      const { name, license } = JSON.parse(readFileSync(manifest, "utf8"));
      const terms = String(license ?? "").replace(/[()]/g, "").split(/ OR | AND /);
      if (!terms.every((term) => free.has(term.trim()))) bad.push(`${name}: ${license}`);
      walk(join(dir, "node_modules"));
    }
  }
};
walk("node_modules");
if (bad.length > 0) {
  console.error("build-bundle: packages outside the license allowlist; refusing to build:");
  for (const line of bad) console.error(`  ${line}`);
  process.exit(1);
}
EOF
asset="claude-agent-acp-plus-${version}-bundle.tar.gz"
mkdir -p "$out_dir"
tar -czf "$out_dir/$asset" -C "$stage" package.json README.md LICENSE sdk-pin.env dist node_modules
echo "$out_dir/$asset"
