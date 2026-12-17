#!/usr/bin/env bash
# Print the Agent SDK pin and the Claude Code floor that follows from it, as shell
# assignments a packager copies into the ebuild at bump time:
#
#   CLAUDE_AGENT_SDK_PV=0.3.351   the exact @anthropic-ai/claude-agent-sdk in package.json
#   CLAUDE_CODE_MIN_PV=2.1.351    the CLI that SDK was released with (its package.json
#                                 `claudeCodeVersion`), the floor for dev-util/claude-code
#
# Usage: scripts/sdk-pin.sh   (from the repository root, after npm ci)
#
# Why both are read, not computed: the release bundle carries neither the SDK nor
# the CLI (Anthropic's all-rights-reserved software), so the ebuild fetches the SDK
# from the npm registry and depends on the system Claude Code. Both versions are
# static in the ebuild (SRC_URI and RDEPEND cannot read a tarball), so the bundle
# carries this output as sdk-pin.env and the ebuild dies when they disagree.
set -euo pipefail

sdk_dir="node_modules/@anthropic-ai/claude-agent-sdk"
[[ -f package.json && -f "$sdk_dir/package.json" ]] || {
  echo "sdk-pin: run from the repository root after npm ci" >&2
  exit 2
}

node - "$sdk_dir/package.json" <<'EOF'
const { readFileSync } = require("node:fs");
const fail = (message) => {
  console.error(`sdk-pin: ${message}`);
  process.exit(1);
};
const root = JSON.parse(readFileSync("package.json", "utf8"));
const installed = JSON.parse(readFileSync(process.argv[2], "utf8"));
const pin = root.dependencies?.["@anthropic-ai/claude-agent-sdk"];
const exact = /^\d+\.\d+\.\d+$/;
if (!exact.test(pin ?? "")) fail(`the SDK dependency is not an exact version: ${pin}`);
if (installed.version !== pin) fail(`installed SDK ${installed.version} is not the pin ${pin}; run npm ci`);
const cli = installed.claudeCodeVersion;
if (!exact.test(cli ?? "")) fail(`SDK ${pin} declares no claudeCodeVersion`);
console.log(`CLAUDE_AGENT_SDK_PV=${pin}`);
console.log(`CLAUDE_CODE_MIN_PV=${cli}`);
EOF
