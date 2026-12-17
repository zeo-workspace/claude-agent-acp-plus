#!/usr/bin/env bats
#
# scripts/build-bundle.sh and scripts/sdk-pin.sh: the release bundle carries only
# freely licensed code, never Anthropic's Agent SDK or Claude CLI, and names the
# SDK version and Claude Code floor a packager must supply.
#
# `npm` is replaced by a double first on PATH that records its arguments and
# fills the stage's node_modules the way a test asks, so the suite never reaches
# the registry.

setup() {
  # shellcheck source=/dev/null
  source "$BATS_TEST_DIRNAME/helpers/stubs.bash"
  stubs_init
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/build-bundle.sh"
  PIN="$REPO_ROOT/scripts/sdk-pin.sh"

  # A checkout with what the scripts read and copy.
  WORK="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$WORK/dist" "$WORK/node_modules/@anthropic-ai/claude-agent-sdk"
  printf '{"dependencies":{"@anthropic-ai/claude-agent-sdk":"0.3.341"}}\n' >"$WORK/package.json"
  printf '{"name":"@anthropic-ai/claude-agent-sdk","version":"0.3.341","claudeCodeVersion":"2.1.341"}\n' \
    >"$WORK/node_modules/@anthropic-ai/claude-agent-sdk/package.json"
  for file in package-lock.json README.md LICENSE; do
    printf '{}\n' >"$WORK/$file"
  done
  printf 'export {};\n' >"$WORK/dist/index.js"
  OUT="$BATS_TEST_TMPDIR/out"

  # The npm double: records its arguments, then lays out node_modules as a real
  # install would (the SDK and a free dependency), plus what NPM_LAYOUT adds.
  cat >"$STUB_DIR/npm" <<'EOF'
#!/usr/bin/env bash
printf 'npm %s\n' "$*" >>"$STUB_LOG"
pkg() { mkdir -p "node_modules/$1"; printf '{"name":"%s","license":"%s"}\n' "$1" "$2" >"node_modules/$1/package.json"; }
pkg @anthropic-ai/claude-agent-sdk "SEE LICENSE IN README.md"
pkg @anthropic-ai/sdk Apache-2.0
pkg zod MIT
case "${NPM_LAYOUT:-clean}" in
sdk-binary)
  pkg @anthropic-ai/claude-agent-sdk-linux-x64 "SEE LICENSE IN LICENSE.md"
  printf 'ELF\n' >node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude ;;
stray-claude)
  mkdir -p node_modules/zod/bin && printf 'ELF\n' >node_modules/zod/bin/claude ;;
proprietary)
  pkg zod/node_modules/closed-thing UNLICENSED ;;
esac
EOF
  chmod +x "$STUB_DIR/npm"
}

@test "shellcheck reports no findings for build-bundle.sh and sdk-pin.sh" {
  run shellcheck "$SCRIPT" "$PIN"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "installs production dependencies without the optional ones" {
  cd "$WORK"
  run "$SCRIPT" 1.2.3 "$OUT"
  [ "$status" -eq 0 ]
  grep -qE '^npm ci .*--omit=dev' "$STUB_LOG"
  grep -qE '^npm ci .*--omit=optional' "$STUB_LOG"
}

@test "writes a flat bundle with no Agent SDK at all, and its pin" {
  cd "$WORK"
  run "$SCRIPT" 1.2.3 "$OUT"
  [ "$status" -eq 0 ]
  [ "$output" = "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz" ]
  run tar -tzf "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz"
  [[ "$output" == *"dist/index.js"* ]]
  [[ "$output" == *"node_modules/@anthropic-ai/sdk/package.json"* ]]
  [[ "$output" != *"claude-agent-sdk"* ]]
  [[ "$output" != *"package-lock.json"* ]]
  run tar -xzOf "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz" sdk-pin.env
  [ "$output" = $'CLAUDE_AGENT_SDK_PV=0.3.341\nCLAUDE_CODE_MIN_PV=2.1.341' ]
}

@test "refuses when an SDK platform package reaches the stage" {
  cd "$WORK"
  NPM_LAYOUT=sdk-binary run "$SCRIPT" 1.2.3 "$OUT"
  [ "$status" -eq 1 ]
  [[ "$output" == *"refusing to build"* ]]
  [[ "$output" == *"claude-agent-sdk-linux-x64"* ]]
  [ ! -e "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz" ]
}

@test "refuses when any file named claude reaches the stage" {
  cd "$WORK"
  NPM_LAYOUT=stray-claude run "$SCRIPT" 1.2.3 "$OUT"
  [ "$status" -eq 1 ]
  [[ "$output" == *"zod/bin/claude"* ]]
}

@test "refuses a nested package outside the license allowlist" {
  cd "$WORK"
  NPM_LAYOUT=proprietary run "$SCRIPT" 1.2.3 "$OUT"
  [ "$status" -eq 1 ]
  [[ "$output" == *"closed-thing: UNLICENSED"* ]]
  [ ! -e "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz" ]
}

@test "rejects a version that is not X.Y.Z" {
  cd "$WORK"
  run "$SCRIPT" 'v1.2.3;rm' "$OUT"
  [ "$status" -eq 2 ]
}

@test "sdk-pin fails when the installed SDK is not the pin" {
  cd "$WORK"
  printf '{"version":"0.3.340","claudeCodeVersion":"2.1.340"}\n' \
    >node_modules/@anthropic-ai/claude-agent-sdk/package.json
  run "$PIN"
  [ "$status" -eq 1 ]
  [[ "$output" == *"is not the pin 0.3.341"* ]]
}

@test "sdk-pin fails on a ranged pin" {
  cd "$WORK"
  printf '{"dependencies":{"@anthropic-ai/claude-agent-sdk":"^0.3.341"}}\n' >package.json
  run "$PIN"
  [ "$status" -eq 1 ]
  [[ "$output" == *"not an exact version"* ]]
}

@test "prints only the bundle path on stdout, even when npm reports on stdout" {
  # publish.yml captures stdout as the asset path; npm ci prints its "added N
  # packages" summary on stdout even at --loglevel=error, which broke v0.44.0's
  # upload ("no matches found for `added 105 packages …`").
  printf 'printf "added 3 packages in 1s\\n"\n' >>"$STUB_DIR/npm"
  cd "$WORK"
  run bash -c '"$0" 1.2.3 "$1" 2>/dev/null' "$SCRIPT" "$OUT"
  [ "$status" -eq 0 ]
  [ "$output" = "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz" ]
}
