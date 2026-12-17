#!/usr/bin/env bats
#
# scripts/build-bundle.sh: the release bundle never carries the Claude CLI.
#
# `npm` is replaced by a double first on PATH that records its arguments and
# fills the stage's node_modules the way a test asks, so the suite never reaches
# the registry. What is asserted: the install omits optional dependencies (the
# SDK's platform packages, each holding Anthropic's all-rights-reserved Claude
# Code binary), and the guard refuses a stage where a Claude binary got in anyway.

setup() {
  # shellcheck source=/dev/null
  source "$BATS_TEST_DIRNAME/helpers/stubs.bash"
  stubs_init
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/build-bundle.sh"

  # A checkout with what the script copies.
  WORK="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$WORK/dist"
  for file in package.json package-lock.json README.md LICENSE; do
    printf '{}\n' >"$WORK/$file"
  done
  printf 'export {};\n' >"$WORK/dist/index.js"
  OUT="$BATS_TEST_TMPDIR/out"

  # The npm double: records its arguments, then lays out node_modules as
  # NPM_LAYOUT says ("clean", or "sdk-binary" for a stage the guard must refuse).
  cat >"$STUB_DIR/npm" <<'EOF'
#!/usr/bin/env bash
printf 'npm %s\n' "$*" >>"$STUB_LOG"
mkdir -p node_modules/@anthropic-ai/claude-agent-sdk
printf '{}\n' >node_modules/@anthropic-ai/claude-agent-sdk/package.json
if [ "${NPM_LAYOUT:-clean}" = sdk-binary ]; then
  mkdir -p node_modules/@anthropic-ai/claude-agent-sdk-linux-x64
  printf 'ELF\n' >node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude
fi
if [ "${NPM_LAYOUT:-clean}" = stray-claude ]; then
  mkdir -p node_modules/some-dep/bin
  printf 'ELF\n' >node_modules/some-dep/bin/claude
fi
EOF
  chmod +x "$STUB_DIR/npm"
}

@test "shellcheck reports no findings for build-bundle.sh" {
  run shellcheck "$SCRIPT"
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

@test "writes a flat bundle holding the JS SDK and no Claude binary" {
  cd "$WORK"
  run "$SCRIPT" 1.2.3 "$OUT"
  [ "$status" -eq 0 ]
  [ "$output" = "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz" ]
  run tar -tzf "$OUT/claude-agent-acp-plus-1.2.3-bundle.tar.gz"
  [[ "$output" == *"package.json"* ]]
  [[ "$output" == *"dist/index.js"* ]]
  [[ "$output" == *"node_modules/@anthropic-ai/claude-agent-sdk/package.json"* ]]
  [[ "$output" != *"claude-agent-sdk-linux"* ]]
  [[ "$output" != *"package-lock.json"* ]]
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
  [[ "$output" == *"some-dep/bin/claude"* ]]
}

@test "rejects a version that is not X.Y.Z" {
  cd "$WORK"
  run "$SCRIPT" 'v1.2.3;rm' "$OUT"
  [ "$status" -eq 2 ]
}
