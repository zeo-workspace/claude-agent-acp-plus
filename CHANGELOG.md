# Changelog

## [0.46.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.45.1...v0.46.0) (2026-12-30)


### Features

* report token usage per model call and per session ([0147f7c](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0147f7c9fdde895113b68fa90ad286a4acd4a89e))
* say when a turn waits for the API, once per wait ([60b0872](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/60b0872cf68125b05060d65b5a02dbf5317db8c2))


### Bug Fixes

* a reopened session does not come back in bypass mode ([b7d9cc4](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/b7d9cc405fb489f96f5d2d8064e1f59f0fde0002))
* a reopened session does not take bypass from the user's settings ([0bc429e](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0bc429e1ce124065325ed7308cf38c82e26f2d7b))
* a rewind answers once the process it replaced has exited ([c2816f4](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/c2816f4a0630ef8d64dacff0502bce6c7e0fbc33))
* list sessions that start with an image or come from another machine ([438865e](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/438865e6c16c1c8555f75cbd9583331bb5ef75c8))
* one order for a session's model, the conversation before the settings ([8ba1d4b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8ba1d4b1f5e4417877acf6aa2a18942e11a280a7))
* prose between tool calls is part of the reply, and a reply is sent once ([cffc105](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/cffc105ff897db2015ac29b4c00a2f649335d9f7))
* **security:** refuse unsafe session ids and stop hooks from waiting for the client ([963ce3e](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/963ce3e6c5ae91062e08f38da92531eaafd88749))


### Miscellaneous Chores

* **deps:** bump google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml ([#315](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/315)) ([3046f30](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/3046f306604bee2bf80523749569ab23546b62b5))
* **deps:** move to ACP SDK 2.16.1 and keep session/rewind and usage on v1 ([6d6a77f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/6d6a77f9a9f8bb6e3d2d7fb24c332b4febe20629))
* **deps:** update the minor group, hono and minimatch ([#313](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/313)) ([2d95bb5](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2d95bb5ab331a57e9bdcbb941c94a8417548d753))

## [0.45.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.45.0...v0.45.1) (2026-12-23)


### Bug Fixes

* log a hook only when it failed, and ignore vcs_state_changed ([#303](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/303)) ([2c6299a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2c6299a540ae3cb1efe1f54c9f80abdfe725313a))


### Miscellaneous Chores

* **deps:** bump @babel/runtime from 7.29.17 to 7.29.20 ([#299](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/299)) ([dce004d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/dce004d9bccdfc7818a0e0c2686d2c306a87e1c7))
* **deps:** bump hono from 4.13.23 to 4.13.27 ([#298](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/298)) ([1faabfb](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/1faabfba59a4316156c114554e5af844a3db6d90))
* **deps:** bump the actions group with 2 updates ([#300](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/300)) ([2e71ae1](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2e71ae18c7be59fabd57497ad5f8d263b5b025ad))
* **deps:** bump the minor group across 1 directory with 21 updates ([#301](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/301)) ([73c07a9](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/73c07a9210087608cb245f7eddc03d679a483d13))

## [0.45.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.44.2...v0.45.0) (2026-12-19)


### Features

* rewind a session in place with session/rewind (upstream [#1848](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1848), [#1853](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1853)) ([53f5459](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/53f5459a6e7e59e8fcec4e57adf3b5854d7918bc))


### Bug Fixes

* _claude/restoreFiles refuses a cursor the conversation no longer has ([1a0bbef](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/1a0bbef96255f106a92fa4b3d65f8b650edcdc8d))
* _claude/restoreFiles reports the files it changed ([e1e18c4](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/e1e18c435b0c4554311855c4979fcc711670231f))


### Code Refactoring

* rename the rewind-by-fork module to free session-rewind.ts ([1d6a929](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/1d6a929f6f5c57d7d708784430217eb10860737b))


### Miscellaneous Chores

* **deps:** bump the minor group across 1 directory with 6 updates ([#292](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/292)) ([5c09805](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/5c09805d44960ffbcdf3bfcd7b31aa8f6e8194f2))


### Documentation

* the cursor example names `anchor`, as the code and the schema do ([af21f61](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/af21f617da069898e144f37bb392fd6636cc281d))

## [0.44.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.44.1...v0.44.2) (2026-12-18)


### Bug Fixes

* list a resumed Fable session's model as `fable` (upstream [#1548](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1548)) ([#293](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/293)) ([aced0ad](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/aced0ad122e3f877a4e2e65f2e556f410b9cba87))

## [0.44.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.44.0...v0.44.1) (2026-12-17)


### Bug Fixes

* **release:** keep npm's install summary off the bundle path on stdout ([#290](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/290)) ([aa88347](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/aa883477126f053f3a9889eaef9f5db1aed1b84e))

## [0.44.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.43.1...v0.44.0) (2026-12-17)


### Features

* advertise _claude/restoreFiles at initialize to a client with cursors ([22fb893](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/22fb893dbeeda98439b1055b2ecc07772eb874be))
* announce ACP v1 session cursors, fork at a cursor, _claude/restoreFiles ([b9d35fd](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/b9d35fd35a34c5042fc466f7f63341bc3573aba0))
* parity round 28 -- ACP v1 cursors, restoreFiles, no bundled Claude CLI ([6696f40](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/6696f4046f97e2d31bab3cd822c587eeb15845ab))


### Bug Fixes

* keep each subagent's tasks in its own child session's plan ([#1841](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1841)) ([34cc595](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/34cc5958a7c9a2af512589fe7f5d8964ba92358e))
* keep Markdown fences in tool errors inside the error block ([#1829](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1829)) ([18759b5](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/18759b5602eb325a77efbae39e48dfe9043ff68d))
* launch npm-installed Claude Code from claude.cmd on Windows ([#1752](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1752)) ([94f8f31](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/94f8f319ebc048743186c5da7b65aeaca10c3206))
* leave no orphaned Claude Code process when session requests overlap ([#1860](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1860)) ([d0651b1](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d0651b1b2220e889dc4aee7622219ee2b23e36df))
* refuse a typed /clear, /reset or /new, whose new conversation a session/load can't find ([#1824](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1824)) ([a456675](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/a4566753a711d9ebe98d1a1549f589c6c1a2bdfe))
* report a 403 as a refused request, not as a sign-out ([#1818](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1818)) ([446610a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/446610ad7e16598d6e43a3c058288250ef8d3938))
* show a CRLF file's old text with LF line endings in a Write's preview ([#1859](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1859)) ([25dd241](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/25dd241a531bfcc0dc2db902187ee148d28686c2))
* show the effort level that Claude Code runs ([#1816](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1816)) ([d56c1dc](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d56c1dc6879e3d1834d0d83c1b0c9eb5c5e9eced))
* show the model Claude Code runs on a fresh session ([#1832](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1832)) ([0815a08](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0815a087ca7454fd9724f8e7dfd3dc3353711b1f))
* start every fork and rewind of a live session in its live permission mode ([#1755](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1755)) ([13f3cbe](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/13f3cbefbcc8b0b03eb75ac0b8332aeabf3e3f72))
* the bundle carries no Agent SDK either; npm installs keep the SDK's CLI first ([086318b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/086318beac591fa4e8437743b1c5b64fb4991a7d))
* the release bundle no longer carries the Claude CLI; run the system claude ([b5b41f8](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/b5b41f8537d81f06f4c1aee7f071d0dd9ca0f22c))
* title each forked session from its own prompts ([#1826](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1826)) ([957c476](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/957c47670d09c1070569b9c4001fd9d57f56af38))
* update to @anthropic-ai/claude-agent-sdk 0.3.351 and ACP SDK 2.15.0 ([52659fc](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/52659fce6efa2c3ec584c90bfb85d73571184667))

## [0.43.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.43.0...v0.43.1) (2026-12-15)


### Bug Fixes

* a Write's preview shows the text it replaces, not a creation diff ([122d47a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/122d47a2b76d5bbbb89ebb54ad73c3d97caa2019))
* a Write's preview shows the text it replaces, not a creation diff ([7820cf6](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/7820cf6ea15955164d658c09cd1d67e9cd3aba22))

## [0.43.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.42.4...v0.43.0) (2026-12-14)


### Features

* _claude/hooks/listing -- the hooks that apply to a session, for Zeo's Hooks page (zeo[#1](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1)) ([f849517](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f84951777cf208925f09aba2ec982ec3c23010ca))
* hook activity in the thread -- a notice when a hook fails, the refused card names its hook (zeo[#1](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1)) ([fbae411](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/fbae41139ea27e7c056cbd597246f0d1c7c85ac3))
* hook activity in the thread and _claude/hooks/listing (zeo[#1](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1)) ([d619c53](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d619c5386cddc65fa0664ae19bd4b2cbd8d3d90a))

## [0.42.4](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.42.3...v0.42.4) (2026-12-12)


### Bug Fixes

* copy the transcript when session/fork has no cut point ([30b0294](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/30b0294a44800291e80fc344860d633ea2c1df02))
* copy the transcript when session/fork has no cut point ([0df9140](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0df914096016de16d7c058695c662da425928912))

## [0.42.3](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.42.2...v0.42.3) (2026-12-11)


### Bug Fixes

* an unchecked auto-mode action neither fails the turn nor is refused silently ([#1784](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1784), [#1814](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1814)) ([4dc866a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/4dc866a69ba30a5518f19bcd944e4e83f2b9ec08))
* ANTHROPIC_MODEL from settings env, and scoped skill names stay scoped ([#1767](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1767), [#1776](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1776)) ([becfc4d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/becfc4d3c088ed520b9db54fe2aac0e09f32a42b))
* follow the permission mode that Claude Code reports ([#1740](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1740)) ([2976220](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/29762207a41fd617998bd1fc38a61e75ce54be6f))
* hide the Claude Code commands that do nothing over ACP, keep users' own ([#1786](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1786)) ([1cfd253](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/1cfd2532f6683451b630f325fbbad70c8382e2ea))
* keep the ReportFindings list and fenced Bash output intact ([#1774](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1774), [#1801](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1801)) ([d996d03](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d996d03baeb149f6807e2c8e2ea3c59d608d516f))
* MCP servers and settings over stdin for a CLAUDE_CODE_EXECUTABLE CLI too ([#1741](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1741)); minimatch ^11.0.10 ([1a923c5](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/1a923c58af60bb968f173f0b1968d9b4699847d4))
* refuse to start a session when Claude Code skipped an invalid settings file ([#1719](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1719)) ([76ec227](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/76ec2275e5be6832b23d679b309182f0653a933c))
* steer at the next tool boundary instead of interrupting ([#1809](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1809)) ([431f89a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/431f89aba29a2701770de6ef566c20fd1fbf6d4e))
* the plan continuation is the adapter's text, not a person's ([#1785](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1785)) ([8a3ac2b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8a3ac2bb02b5d385e45db2985037a0c233f625a6))

## [0.42.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.42.1...v0.42.2) (2026-12-10)


### Miscellaneous Chores

* **deps:** agent SDK 0.3.341 (CLI 2.1.341), ACP SDK 2.14.0 ([#275](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/275)) ([64f9aae](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/64f9aae37be3e918a3d0cd0edab88f715d6941c9))

## [0.42.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.42.0...v0.42.1) (2026-12-10)


### Bug Fixes

* **deps:** override minimatch to 11.0.10 (GHSA-3924-r96c-gp9w) ([#269](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/269)) ([307959f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/307959ff7b4e9f57f963dfe5fca8c1748d665c5f))


### Miscellaneous Chores

* **dependabot:** hold standardwebhooks at 1.3.x (GHSA-x3ff-w252-2g7j) ([#270](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/270)) ([126c8de](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/126c8de382cfde00b648b13a52cee29828a5dc3f))
* **deps:** bump @babel/runtime from 7.29.16 to 7.29.17 ([#274](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/274)) ([01efc27](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/01efc27e89de18fb3ff4963b1f9828b9c4c5a28b))
* **deps:** bump cross-spawn from 7.1.1 to 7.1.2 ([#264](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/264)) ([e25cb4b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/e25cb4b88465f3416205a1eaed0be8327031befc))
* **deps:** bump the actions group across 1 directory with 3 updates ([#272](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/272)) ([489e978](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/489e978228a6a3be04b0a4af907c0dfcd703eeb9))
* **deps:** bump the minor group with 9 updates ([#273](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/273)) ([a88d93a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/a88d93ae48331fb3a61f8e470e3333c461403e77))

## [0.42.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.41.2...v0.42.0) (2026-12-03)


### Features

* **usage:** read a kyomei folder's bars from kyomei, never from the CLI ([#261](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/261)) ([ce3f1bf](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/ce3f1bfd2306c36c9de80657b43e3c6aafd51919))

## [0.41.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.41.1...v0.41.2) (2026-12-02)


### Bug Fixes

* **usage:** share the quota sample per account, and keep the context ring when no window comes back ([#259](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/259)) ([89fda64](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/89fda646f961c69e6be0918d1081027c115b3784))

## [0.41.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.41.0...v0.41.1) (2026-12-01)


### Performance Improvements

* **sessions:** cache transcript paths and pre-compaction history ([#257](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/257)) ([a85318c](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/a85318c9485a2d636555a107fbca643152eb2eae))


### Miscellaneous Chores

* **deps:** bump the actions group with 4 updates ([#255](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/255)) ([7a78ffb](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/7a78ffb0189a763bad1fa53c6ac8439db4e8c732))


### Continuous Integration

* checkouts drop their credentials; the release App token asks only for what it uses ([#256](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/256)) ([829881a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/829881a9762b30811280d5c8c25890978d786b0b))

## [0.41.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.40.3...v0.41.0) (2026-11-30)


### Features

* **tasks:** one purpose tag that follows the execution ([#253](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/253)) ([966fa37](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/966fa37d2d3177d41ae57c5478a9b12cf1c7d272))

## [0.40.3](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.40.2...v0.40.3) (2026-11-29)


### Bug Fixes

* **deps:** newest compatible release of every dependency; minimatch override 11.0.9 ([#252](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/252)) ([a7e0f53](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/a7e0f5306c073d4201575dd97c38e99febc1b119))


### Miscellaneous Chores

* **deps:** bump the minor group across 1 directory with 6 updates ([#250](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/250)) ([e870010](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/e8700107f19525ce88c1db9bd65fc272dcb9cb9a))


### Documentation

* README versions from the lockfile; Zeo named as a client ([#249](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/249)) ([8da4939](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8da493952bb773f26c8c55ac64c98b3c0900375d))

## [0.40.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.40.1...v0.40.2) (2026-11-25)


### Bug Fixes

* **mode:** record the permission mode Claude Code says is in effect; agent SDK 0.3.332 ([#246](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/246)) ([992ea76](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/992ea7688b6b959c787719fa492d317aeac72d8a))


### Miscellaneous Chores

* **deps:** bump @babel/runtime from 7.29.13 to 7.29.15 ([#243](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/243)) ([12a180f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/12a180fc0896aa6892dcda80eee74845edc35b97))
* **deps:** bump encodeurl from 2.0.1 to 2.0.3 ([#244](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/244)) ([e5c9f88](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/e5c9f8890afd811be5fe7b7dfc09be76f0c8a892))
* **deps:** bump google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml ([#238](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/238)) ([88df52f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/88df52fc02e1b12f8fff0e6629106ea0b3ccf6f3))
* **deps:** bump the minor group across 1 directory with 44 updates ([#247](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/247)) ([8fcc9fa](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8fcc9fa4004dd6883c06c41e06c47cf0349e3ec9))

## [0.40.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.40.0...v0.40.1) (2026-11-25)


### Bug Fixes

* **security:** MCP servers and settings over stdin; agent SDK 0.3.331, ACP SDK 2.12.0 ([#240](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/240)) ([f492ef7](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f492ef729fbd7f3dbe34ba81d26f24d1c94dac0a))

## [0.40.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.39.2...v0.40.0) (2026-11-22)


### Features

* **mcp:** serve client MCP servers over ACP, and log every dropped server ([#235](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/235)) ([f31f7b4](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f31f7b49ed5b758806e474daa0dd1ba66f562ca7))

## [0.39.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.39.1...v0.39.2) (2026-11-20)


### Bug Fixes

* **prompt:** carry the question-routing rule into resumed sessions ([#232](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/232)) ([10a7019](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/10a70198e7d599e6007c9738a14977c5ebd08c3f))

## [0.39.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.39.0...v0.39.1) (2026-11-17)


### Miscellaneous Chores

* **deps:** bump @babel/runtime from 7.29.10 to 7.29.14 ([#224](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/224)) ([5618f4a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/5618f4a6d8d0f759801d95af6d96e8a2b1e11f67))
* **deps:** bump the actions group with 2 updates ([#225](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/225)) ([be128c8](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/be128c8e7f26ad7a9a055ad0c7e44f09fcf69adc))
* **deps:** bump the minor group across 1 directory with 18 updates ([#226](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/226)) ([82dd75f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/82dd75f1092b90442becfad5d0539c7a3c0f7f35))

## [0.39.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.38.0...v0.39.0) (2026-11-17)


### Features

* **prompt:** steer open questions into AskUserQuestion's card ([#227](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/227)) ([8163c20](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8163c20974870e99f5e54f9c0a9178a3598c889d))

## [0.38.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.37.1...v0.38.0) (2026-11-14)


### Features

* a rate-limit failure carries the turn's rate limit as data.rateLimit ([#1610](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1610)) ([00ea2a4](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/00ea2a4f85d77e54229fa932d0fc27fb6c61be63))
* **btw:** side questions answered beside the turn (_claude/btw, /btw) ([71fd15f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/71fd15f6847e7627ca86c3e21c5ee53c5490cb15))
* **context:** the context window's breakdown on demand (_claude/context/usage) ([d249d33](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d249d3308997dd5ebd61338606291695304b8ce4))
* **fork:** fork from a turn and rewind to it (_claude/forkAt, _claude/rewind) ([ad03687](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/ad03687e76c970cdb75947f26752dbc6f7eeab41))


### Bug Fixes

* **deps:** agent SDK 0.3.325 and ACP SDK 2.6.0, with hook heartbeats dropped and a 1M placeholder window ([#1612](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1612), [#1613](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1613)) ([175047f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/175047fe103d2d4282df2a81249aa866ad4132f6))
* explain Fast mode turned off for preference, unknown, or a new code ([#1602](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1602)) ([06079d8](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/06079d8ff24107bee177244b99b204791dd16fe9))
* fail the tool calls of a response Claude Code took back ([#1616](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1616)) ([647b519](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/647b5190287d988b8e8f6250f90b6d31408d3890))
* settle live steers folded into autonomous cycles ([#1185](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1185)) ([fb1f3b0](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/fb1f3b0bfe2e5d1696c650ec931feab1d1108f6a))
* settle steered turns on the result that answers the steer ([#1166](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1166)) ([fc9f571](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/fc9f571c0dbb2901a14ee9de9627319af208918d))
* **tasks:** a Monitor the model called reaches the tasks feed ([#1538](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1538)) ([7a72d2b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/7a72d2b4f5abf5b70fa1eeaadd059de2b6e3ce7d))
* **tasks:** a subagent's background command keeps its terminal running ([#1540](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1540)) ([31c6c76](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/31c6c766fc4ffc51f697ebdba85548ea4fd34c7b))

## [0.37.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.37.0...v0.37.1) (2026-11-13)


### Miscellaneous Chores

* **deps:** bump encodeurl from 2.0.0 to 2.0.1 ([#204](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/204)) ([cdc1923](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/cdc1923078b4e38f51e866abacf034e473593389))
* **deps:** bump github/codeql-action/upload-sarif ([#212](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/212)) ([e6eb4c7](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/e6eb4c783007c40d671aa66a63d336a9a131ec1e))

## [0.37.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.36.0...v0.37.0) (2026-11-13)


### Features

* message times, task purpose tags, tasks/output byte offset (§6.4, §6.2, §6.1); fix: resumed pinned-model occupancy (§6.15) ([#219](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/219)) ([a3378b8](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/a3378b884e6043e874999058f0474eb0e70a7809))


### Miscellaneous Chores

* **deps:** bump the minor group across 1 directory with 14 updates ([#217](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/217)) ([f16e689](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f16e6899bb8693103e47d4990bc632bfb7706122))

## [0.36.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.35.0...v0.36.0) (2026-11-09)


### Features

* **plan:** keyed plan and start-over (§5.1); fix(tasks): cancelled turn ends foreground tasks (§5.3) ([#210](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/210)) ([61e38e7](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/61e38e795ffc8ef3bba82ca32cfdce6f919aac01))

## [0.35.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.34.1...v0.35.0) (2026-11-09)


### Features

* upstream ports for parity round 24 ([#1479](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1479), [#1496](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1496), [#1431](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1431), [#1508](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1508), [#1464](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1464) …) ([#206](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/206)) ([dd934a3](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/dd934a3df30de604dac7738e8ed2e00fe0cb0a96))


### Bug Fixes

* **deps:** agent SDK 0.3.319 (bundled CLI 2.1.319), @anthropic-ai/sdk 1.6.0 ([#205](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/205)) ([5b07738](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/5b077385890edc950c8fd118e4f3db7858e41bc3))
* relay a rate_limit_event that arrives before the turn's first assistant frame ([#1534](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/1534)) ([#209](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/209)) ([1e4954f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/1e4954f9385d04193d6b4e982feed3b7322b72eb))

## [0.34.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.34.0...v0.34.1) (2026-11-09)


### Miscellaneous Chores

* **deps:** bump the minor group across 1 directory with 6 updates ([#201](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/201)) ([9c99324](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/9c99324b85c391403ab139a90cb0baea300ffb31))

## [0.34.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.33.0...v0.34.0) (2026-11-06)


### Features

* **065:** subagents become child sessions under the ACP subagents RFD ([#199](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/199)) ([990b473](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/990b47339c7f6f8c7909c7e83006dc261101e860))

## [0.33.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.32.0...v0.33.0) (2026-11-04)


### Features

* **071:** /usage recommendations with their fixes ([2c62b06](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2c62b0695aac6bcd85e0e00d889835aa863d9bdd))


### Bug Fixes

* **071:** Thinking Off keeps its meaning on the new SDK ([2c62b06](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2c62b0695aac6bcd85e0e00d889835aa863d9bdd))


### Miscellaneous Chores

* **071:** release as 0.33.0 ([#197](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/197)) ([f3b1221](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f3b1221888b15f88a50fe55d6a71296a5d1875a3))


### Build System

* **071:** ACP SDK 2.4.0, agent SDK 0.3.318, @anthropic-ai/sdk 1.4.0 ([2c62b06](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2c62b0695aac6bcd85e0e00d889835aa863d9bdd))

## [0.32.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.31.1...v0.32.0) (2026-11-04)


### Features

* **plan-updates:** name the option "ToDo" ([#193](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/193)) ([5be3137](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/5be31376e050e18cc18c7d2925d9a4059af922e4))


### Miscellaneous Chores

* **deps:** bump the actions group with 2 updates ([#189](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/189)) ([c6c3c76](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/c6c3c76df57c32f1187ed2bdd88ac636938db4c1))
* **deps:** bump the minor group with 13 updates ([#190](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/190)) ([624170c](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/624170ce6ecd214b2790106f078798d9b1f33b42))

## [0.31.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.31.0...v0.31.1) (2026-11-02)


### Bug Fixes

* **deps:** override minimatch to 11.0.1 (GHSA-g3hv-75wg-m249) ([cb53897](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/cb53897e302b67d311bdc92c8f9183c51a2e89fe))


### Miscellaneous Chores

* **deps:** bump fast-uri from 3.1.8 to 3.1.9 ([49009e5](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/49009e57538b50fa4e481e56880dacd66c962290))
* **deps:** bump the actions group with 2 updates ([687ca57](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/687ca5708a4fe4842b3f9c7d107aecb0d276cd38))
* **deps:** bump the minor group across 1 directory with 41 updates ([32f07c7](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/32f07c7449d76c76271bc5a6d306e5d86bc534ef))

## [0.31.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.30.1...v0.31.0) (2026-10-29)


### Features

* **062:** fast-mode overage refused turns fast off and says so ([fc11943](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/fc1194317d328374e1efd3e9ef7f6b7d01b5eebd))
* **062:** offer Plan updates, so Zed's plan view fills on current models ([941b13d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/941b13d4b56a4fe368a459885904a0b6a212d0d8))
* **062:** titles at prompt time, and fork titles without the effort ([7370a98](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/7370a984557ed0f9bcd5704ac4020c7121745b66))


### Bug Fixes

* **062:** delete and changed resume survive a never-prompted session ([79612ad](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/79612ad5f0e5f97a28d9f50445cfd3202e1fcc4f))


### Miscellaneous Chores

* **062:** release claude-agent-acp-plus 0.31.0 ([439ec55](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/439ec55256c334966177fef2022d8208730dd69e))

## [0.30.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.30.0...v0.30.1) (2026-10-22)


### Miscellaneous Chores

* **deps:** bump the actions group with 4 updates ([0e0c04c](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0e0c04c897bbca7793057f3e8f1b301af353c183))
* **deps:** bump the minor group across 1 directory with 41 updates ([8a3adfb](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8a3adfb92f03fbe9e1d7f8286bd6e320f6b2c4e4))


### Continuous Integration

* recover a half-failed release by dispatch ([ac1edb3](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/ac1edb37697fa2f0171cf849db587309c21a6fca))

## [0.30.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.29.0...v0.30.0) (2026-10-14)


### Features

* **deps:** bump claude-agent-sdk to 0.3.296 and the ACP SDK to 1.8.0 ([281cefd](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/281cefde52b91744d159d50e56634a6d06b8525f))


### Miscellaneous Chores

* **deps:** apply the minor group of Dependabot [#162](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/162) ([0802d7e](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0802d7e660223ad0d5bb7cb1a2686e18fbb02634))
* **deps:** bump @babel/runtime from 7.29.7 to 7.29.10 ([8afe7ce](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8afe7cef881a0fd44723b2f4475b47e78bc19381))
* **deps:** bump the actions group with 3 updates ([997d781](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/997d7817a7a1e5194a36fd615ca305f71921b120))

## [0.29.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.28.0...v0.29.0) (2026-10-14)


### Features

* **usage:** render the report's usage patterns in /usage ([c2a0a02](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/c2a0a02cac019c8b405ed19e5f43d98422361b5b))


### Bug Fixes

* **bash:** keep a background command's terminal running and report real exit codes ([03b893b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/03b893b6208e9f5d23bb5b4fc3819b20000b62e1))
* **context:** ask for the summary context usage on the background refresh ([6eb305b](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/6eb305b84002def01f106b75c08cd4cb534ed739))
* **prompt:** answer a held turn whose subagent's task_notification is lost ([a7ada26](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/a7ada26a574ad254b5c03c21246fe3fd8daf0d15))
* **tools:** never resolve a tool input path that is not a string ([3eb21ad](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/3eb21adcdebc8ea814bf52c6a14b830ef47fdd01))


### Continuous Integration

* **dependabot:** re-register version updates after the org transfer ([2f2661a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/2f2661ac27887bab25abad293eb928d3b9aaca0e))

## [0.28.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.27.0...v0.28.0) (2026-10-14)


### Features

* **ultracode:** make Ultracode an independent boolean session option ([6e5ec98](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/6e5ec9887f92d7b18291705c5c6a22bef6d1f915))


### Bug Fixes

* **prompt:** settle a prompt folded into an autonomous cycle ([f56db45](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f56db452916394f20cdf46e29171a2db0b7153af))

## [0.27.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.26.0...v0.27.0) (2026-10-14)


### Features

* **usage:** refresh the quota windows on demand and poll every 30 s ([d8fa38f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d8fa38f4a3a6fa8066da6eabba2f01698d499dd8))

## [0.26.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.25.3...v0.26.0) (2026-10-12)


### Features

* **041:** add the task output reader and the version 2 fixtures ([27ee8fc](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/27ee8fc0e2ada6437fa207224b364930c0d8d861))
* **041:** publish a running shell's tail and serve task output over _claude/tasks v2 ([26ea289](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/26ea2891426d864eff0319f8ff3ef9eeed5b4511))


### Bug Fixes

* **041:** drop the background notice's trailing period from the output path ([f39da15](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/f39da159ce2c29461e48982a8d5af8ff4669039d))


### Documentation

* **041:** document _claude/tasks v2 and release the adapter ([81324bf](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/81324bf42b826ea17ca14d0315ce6af8001df4f9))

## [0.25.3](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.25.2...v0.25.3) (2026-10-08)


### Bug Fixes

* **016:** keep client and model text out of the escalation log lines ([8ea211a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/8ea211ac9f5fd453e029398f8ca6d4676bdef8f1))


### Continuous Integration

* **release:** let preflight match a reusable workflow's suffixed check name ([0e6a47d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0e6a47d51c0c6a587abb0df469f11d7bd77d6c42))

## [0.25.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.25.1...v0.25.2) (2026-10-08)


### Bug Fixes

* **016:** show the classifier's reason on the escalation card in Zed ([47af503](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/47af503ce179450d30548585463cdd589486c0a4))

## [0.25.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.25.0...v0.25.1) (2026-10-08)


### Continuous Integration

* **release:** authenticate the release App by client ID ([#146](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/146)) ([535acfd](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/535acfda5163652e592d9edd7a621a2283d0ae77))
* **release:** open release PRs with a GitHub App token ([#144](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/144)) ([4157b9d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/4157b9d18a2347a28a3fc247430a5897884ed832))

## [0.25.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.24.0...v0.25.0) (2026-10-07)


### Features

* **016:** prove classifier escalation end to end and mirror it ([02aeccc](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/02aeccc7700d8711fa1e71e2edf677d01dc21b7c))


### Bug Fixes

* **022:** hold quick foreground shell tasks out of the task feed ([bc0dd7f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/bc0dd7f132d2bc1067010879b9c9817f8802b81c))
* **029:** mirror the auto-mode-only grant and document it ([d569376](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d56937640377c8e4c5805c295186b6dbf21bbee6))


### Miscellaneous Chores

* **deps:** bump source-map-js to 1.2.2 for GHSA-68fv-2mgg-jv7q ([#141](https://github.com/zeo-workspace/claude-agent-acp-plus/issues/141)) ([13087c5](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/13087c57ecb2800535c89e7249267a658fbe73da))

## [0.24.0](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.6...v0.24.0) (2026-10-04)


### Features

* **012:** answer _claude/tasks/stop and /background; progress summaries opt-in ([d686ccd](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/d686ccd84a16a4ac6711e580f1fe27abbb282706))
* **012:** publish the agent's task feed as _claude/tasks ([712917f](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/712917f7222df41b219080b880628aa5464b477d))


### Bug Fixes

* **012:** publish task usage as whole, non-negative numbers ([ed8b008](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/ed8b008902773b20e877718135861094932553bf))


### Documentation

* **012:** document the task feed, its two methods and the summaries switch ([ca380e4](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/ca380e478fc190ffb72206c3b937583435eb4370))

## [0.23.6](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.5...v0.23.6) (2026-10-04)


### Documentation

* refresh the package description and README to the current feature set ([9a445ed](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/9a445edacb819638370530b45d5429778bead1ec))

## [0.23.5](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.4...v0.23.5) (2026-10-04)


### Bug Fixes

* **resume:** reopen a thread in the permission mode it was left in ([0f3385d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/0f3385d72134a1a88126314d8d10f04877402753))

## [0.23.4](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.3...v0.23.4) (2026-10-04)


### Bug Fixes

* **cancel:** end a cancelled turn when the force-cancel fires during an update ([47dd074](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/47dd074e6254c9d339682a1ba971157eb5deb906))
* **close:** answer session/close without waiting for the interrupt reply ([b40b98d](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/b40b98d97464fcd330efb29af9592170a5de5ec7))

## [0.23.3](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.2...v0.23.3) (2026-10-04)


### Bug Fixes

* **replay:** stop replaying other agents' messages and task notifications as prompts ([46f1b16](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/46f1b16194c39d0f154d07c30b4c3052c1ea866c))

## [0.23.2](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.1...v0.23.2) (2026-10-03)


### Bug Fixes

* **deps:** @modelcontextprotocol/sdk 1.31.0 -&gt; 1.32.0, clearing GHSA-22jm-h49p-29qw and GHSA-6prh-2h8m-c8cw ([12d567a](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/12d567aac0479305f0a7be8b1c80006806332a54))

## [0.23.1](https://github.com/zeo-workspace/claude-agent-acp-plus/compare/v0.23.0...v0.23.1) (2026-10-03)


### Bug Fixes

* **deps:** @modelcontextprotocol/sdk 1.30.0 -&gt; 1.31.0, clearing GHSA-6qxp-vccf-f47h ([52989ac](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/52989ace7c59ed7e808890ef7bcdf5c95e9fd2ee))


### Miscellaneous Chores

* point repository URLs at the zeo-workspace organization ([66f4055](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/66f405570bd0bc578ddac4f8fbb24b80cfe87fef))


### Continuous Integration

* run the gitleaks CLI instead of gitleaks-action ([45a6310](https://github.com/zeo-workspace/claude-agent-acp-plus/commit/45a6310b39dca71ba981db8209213acedf91d744))

## [0.23.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.22.2...v0.23.0) (2026-09-30)


### Features

* **deps:** raise the agent SDK pin to 0.3.285, for CLI 2.1.285 and Sonnet 5.5 ([d46aa89](https://github.com/lucascouts/claude-agent-acp-plus/commit/d46aa8968addc6ceb90c95007eb90da54aa4a4f5))


### Bug Fixes

* **session:** route consumer updates to the ACP session after a context clear ([f1ab0d9](https://github.com/lucascouts/claude-agent-acp-plus/commit/f1ab0d94c3d0c8ff0fee171933cf5981f473f0a0))

## [0.22.2](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.22.1...v0.22.2) (2026-09-29)


### Bug Fixes

* **usage:** render /usage from the CLI's synthetic frame and log every fallback ([#123](https://github.com/lucascouts/claude-agent-acp-plus/issues/123)) ([ccc5101](https://github.com/lucascouts/claude-agent-acp-plus/commit/ccc5101bacc1e24875f78506046caf2d9ec7f669))

## [0.22.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.22.0...v0.22.1) (2026-09-29)


### Bug Fixes

* **elicitation:** keep multi-select answers when a custom answer is typed ([a12a8c4](https://github.com/lucascouts/claude-agent-acp-plus/commit/a12a8c425ecf31dd612b138ebedd966f6bd9798b))
* **elicitation:** keep the picked option when custom text is also supplied ([05245ad](https://github.com/lucascouts/claude-agent-acp-plus/commit/05245ad461b401146ab00d7c14835ffcb45e84bf))
* **replay:** a reopened compacted thread replays from its first prompt ([ead5647](https://github.com/lucascouts/claude-agent-acp-plus/commit/ead5647106e45dea9805cfaf4f7cb3f2da36d1fd))
* **thinking:** a fresh thread's first turn no longer carries the recreate note ([26628e9](https://github.com/lucascouts/claude-agent-acp-plus/commit/26628e96e45eb06034d382c71f2f8da3d368c511))

## [0.22.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.21.0...v0.22.0) (2026-09-29)


### Features

* **notices:** send live advisories as ACP session notices ([46a0457](https://github.com/lucascouts/claude-agent-acp-plus/commit/46a045758e5817e9ca67b6377a82883f9c05be03))


### Miscellaneous Chores

* **deps:** bump github/codeql-action/upload-sarif in the actions group ([#119](https://github.com/lucascouts/claude-agent-acp-plus/issues/119)) ([77da1a7](https://github.com/lucascouts/claude-agent-acp-plus/commit/77da1a7caeffc34597d6a026531b50b6ea94009b))
* **deps:** bump the minor group across 1 directory with 14 updates ([#120](https://github.com/lucascouts/claude-agent-acp-plus/issues/120)) ([47fab64](https://github.com/lucascouts/claude-agent-acp-plus/commit/47fab64920a8cbcd4101e71fd0533f9eae22fd0f))

## [0.21.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.20.3...v0.21.0) (2026-09-27)


### Features

* **session:** publish the live background-task set to the client ([789cdf2](https://github.com/lucascouts/claude-agent-acp-plus/commit/789cdf216fdfdfc214c9c19c276a77621d4379a3))

## [0.20.3](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.20.2...v0.20.3) (2026-09-26)


### Bug Fixes

* **permissions:** honor permissions.disableBypassPermissionsMode ([bfc8b7a](https://github.com/lucascouts/claude-agent-acp-plus/commit/bfc8b7a92019a703a4a74c9ea057f24500387890))
* **session:** recreate a resumed session whose additional directories changed ([dbbda9d](https://github.com/lucascouts/claude-agent-acp-plus/commit/dbbda9dd476887391ea028efa984cb9b1daae67e))

## [0.20.2](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.20.1...v0.20.2) (2026-09-26)


### Bug Fixes

* **auth:** read "Please run /login" as a sign-out only on an error result ([f3f9c6d](https://github.com/lucascouts/claude-agent-acp-plus/commit/f3f9c6d1cd0e553e7a6d4b8c82fe4d207c89d89b))
* **compaction:** close the three interruption paths the audit found ([d687a14](https://github.com/lucascouts/claude-agent-acp-plus/commit/d687a146dec50063c1af8a5798d9a5ac13444aed))
* **plan:** continue a clear-context plan approved in a background followup ([9eb23bc](https://github.com/lucascouts/claude-agent-acp-plus/commit/9eb23bcd34b90d2155d66d78bcdd9f92a8e37199))
* **plan:** offer bypass alongside auto when approving a plan ([41982be](https://github.com/lucascouts/claude-agent-acp-plus/commit/41982bef49400ebeb63ca81584f9a57738a5152a))
* **plan:** publish the effective mode after a plan is approved ([7889619](https://github.com/lucascouts/claude-agent-acp-plus/commit/788961976a59fcf06a6f12f72c12e702d9217668))
* **replay:** replay marker-only slash skill prompts ([c9cfe04](https://github.com/lucascouts/claude-agent-acp-plus/commit/c9cfe04b7927d1a3972200229633c311416c7c25))
* **startup:** keep the agent starting when the managed-policy tier cannot be read ([ec5fedd](https://github.com/lucascouts/claude-agent-acp-plus/commit/ec5fedd886be4ca91cc131c9c66aee9116384c74))
* **tools:** render Write calls that use the path/file_text aliases ([2727eed](https://github.com/lucascouts/claude-agent-acp-plus/commit/2727eed3a236fc13550f2123cb44369cbc6567da))
* **usage:** keep the context meter when a synthetic frame follows a real one ([bc67f70](https://github.com/lucascouts/claude-agent-acp-plus/commit/bc67f70d210d64c717e2166889b2860f370f3705))


### Miscellaneous Chores

* **deps-dev:** bump prettier from 3.9.7 to 3.9.8 in the minor group ([#114](https://github.com/lucascouts/claude-agent-acp-plus/issues/114)) ([924dfcc](https://github.com/lucascouts/claude-agent-acp-plus/commit/924dfccc1437a0a4b973fa862eca093aeea978a5))

## [0.20.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.20.0...v0.20.1) (2026-09-23)


### Miscellaneous Chores

* **deps:** bump the minor group across 1 directory with 5 updates ([#112](https://github.com/lucascouts/claude-agent-acp-plus/issues/112)) ([06d834d](https://github.com/lucascouts/claude-agent-acp-plus/commit/06d834d5c069c1043d3c59a13f3fb73be13568a9))

## [0.20.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.19.0...v0.20.0) (2026-09-23)


### Features

* **models:** offer only the newest model of each family in the picker ([3296fd2](https://github.com/lucascouts/claude-agent-acp-plus/commit/3296fd2cb054854770024ba5c01dfb9ac2c955da))


### Miscellaneous Chores

* **deps:** raise the agent SDK pin to 0.3.280, for CLI 2.1.280 ([2bbd4be](https://github.com/lucascouts/claude-agent-acp-plus/commit/2bbd4becc155eb067e92a672ea3c61b58fcca276))
* **deps:** take the fork's 0.3.273, and say what still holds the pin ([8410929](https://github.com/lucascouts/claude-agent-acp-plus/commit/8410929091edeed55599265be0e3ee8a47f28f00))


### Documentation

* **compaction:** the fifth copy, in the repository that publishes ([50df2c7](https://github.com/lucascouts/claude-agent-acp-plus/commit/50df2c704eb0435e34e600c6ec69a96846fdb071))

## [0.19.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.18.0...v0.19.0) (2026-09-22)


### Features

* **session-failure:** say what a no-response retry waited for, and for how long ([952bb10](https://github.com/lucascouts/claude-agent-acp-plus/commit/952bb10911ded6fe01cd360cf49960a2a517670c))
* **turn:** sweep unpayable trailing-idle debt at the running transition ([253b9c8](https://github.com/lucascouts/claude-agent-acp-plus/commit/253b9c8d3ed582353e225ca4a65056dd226490ce))


### Bug Fixes

* **deps:** pin the agent SDK back to 0.3.269, below the CLI 2.1.270 cliff ([cddfd82](https://github.com/lucascouts/claude-agent-acp-plus/commit/cddfd82fc3c14266950bc020ef74aca5b6a0baef))


### Miscellaneous Chores

* **deps-dev:** bump nanoid from 3.3.18 to 3.3.19 ([#103](https://github.com/lucascouts/claude-agent-acp-plus/issues/103)) ([4ccfb3c](https://github.com/lucascouts/claude-agent-acp-plus/commit/4ccfb3cc548ff4d01d220a0246e3716951d47713))
* **deps-dev:** bump obug from 2.1.4 to 2.2.1 ([#104](https://github.com/lucascouts/claude-agent-acp-plus/issues/104)) ([6ee1755](https://github.com/lucascouts/claude-agent-acp-plus/commit/6ee1755fda6c0fdf59babc1cd8834be2212adaa0))
* **deps:** bump fast-uri from 3.1.7 to 3.1.8 ([#109](https://github.com/lucascouts/claude-agent-acp-plus/issues/109)) ([e9824a8](https://github.com/lucascouts/claude-agent-acp-plus/commit/e9824a872fdbed7c3430615bd80ab87c488256fe))
* **deps:** bump the actions group with 2 updates ([#105](https://github.com/lucascouts/claude-agent-acp-plus/issues/105)) ([d93a6eb](https://github.com/lucascouts/claude-agent-acp-plus/commit/d93a6ebde15b16202d6fc6b82455643067abc10d))
* **deps:** bump the minor group across 1 directory with 14 updates ([#106](https://github.com/lucascouts/claude-agent-acp-plus/issues/106)) ([e1db876](https://github.com/lucascouts/claude-agent-acp-plus/commit/e1db8767abd1264a1409b6e4a4fb4b01e1fd9177))
* **deps:** bump the minor group with 4 updates ([#108](https://github.com/lucascouts/claude-agent-acp-plus/issues/108)) ([2c879ff](https://github.com/lucascouts/claude-agent-acp-plus/commit/2c879ffd2a8ac5252913f3043169860a559631f9))


### Continuous Integration

* **dependabot:** stop proposing agent SDK bumps, which are ports not bumps ([af10bdd](https://github.com/lucascouts/claude-agent-acp-plus/commit/af10bdd6c9796450c3a45c7e769c6a8dc44fc2da))

## [0.18.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.17.0...v0.18.0) (2026-09-19)


### Features

* **permissions:** honour the CLI's defaultToNo and suppressAlwaysAllowRule ([170cb69](https://github.com/lucascouts/claude-agent-acp-plus/commit/170cb69218b211d166280eef55fea79637f459be))


### Bug Fixes

* **diff:** stop rendering the EOF marker as a line of the file ([ab35925](https://github.com/lucascouts/claude-agent-acp-plus/commit/ab35925ff8602675d3cadb4cefb51bd06118c615))
* **permissions:** show the shell command being approved, not its description ([52719aa](https://github.com/lucascouts/claude-agent-acp-plus/commit/52719aad2beb36449b7c901413ebd94cb2986db2))


### Miscellaneous Chores

* **deps:** bump the minor group across 1 directory with 26 updates ([#99](https://github.com/lucascouts/claude-agent-acp-plus/issues/99)) ([ca005a7](https://github.com/lucascouts/claude-agent-acp-plus/commit/ca005a79d8f625b5d40726ca6a0615faf7788922))

## [0.17.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.16.0...v0.17.0) (2026-09-19)


### Features

* **tools:** carry the standard ACP `name` on the initial tool_call ([ffac107](https://github.com/lucascouts/claude-agent-acp-plus/commit/ffac107bbccdb1aa6dcb2cb99d451aa4be586d0f))


### Bug Fixes

* **replay:** strip injected system reminders from replayed prompts ([3cb0462](https://github.com/lucascouts/claude-agent-acp-plus/commit/3cb0462284b4f45d4de28b724cc654dc7d759ec3))


### Miscellaneous Chores

* **deps:** raise the agent SDK pin to 0.3.263 ([56d51e3](https://github.com/lucascouts/claude-agent-acp-plus/commit/56d51e3a6ab61c17f18d92905b6d5ab42d58097b))

## [0.16.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.15.2...v0.16.0) (2026-09-12)


### Features

* **resume:** read the live model from the transcript, not only from the report ([8e7a783](https://github.com/lucascouts/claude-agent-acp-plus/commit/8e7a783707f948235c5afb372837143da5b28c1b))


### Continuous Integration

* local exit 0 -- 1196 passed, 31 skipped. ([8e7a783](https://github.com/lucascouts/claude-agent-acp-plus/commit/8e7a783707f948235c5afb372837143da5b28c1b))

## [0.15.2](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.15.1...v0.15.2) (2026-09-11)


### Miscellaneous Chores

* **deps-dev:** bump vitest from 4.1.11 to 5.0.0 ([#92](https://github.com/lucascouts/claude-agent-acp-plus/issues/92)) ([7d42e18](https://github.com/lucascouts/claude-agent-acp-plus/commit/7d42e183245affa3f4df23f493f5fb020df3b953))

## [0.15.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.15.0...v0.15.1) (2026-09-09)


### Bug Fixes

* **usage:** an API-key session shares nothing, so the key never reaches a hash ([1606b98](https://github.com/lucascouts/claude-agent-acp-plus/commit/1606b98baff993ed6117a17417e5e3f549a37310))

## [0.15.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.14.0...v0.15.0) (2026-09-09)


### Features

* **usage:** one quota sample per machine, shared between adapter processes ([f46da14](https://github.com/lucascouts/claude-agent-acp-plus/commit/f46da14e3a696544c0d182bf5920380e3d6def8f))

## [0.14.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.13.0...v0.14.0) (2026-09-08)


### Features

* **usage:** refresh the quota windows while the session is idle ([f925bfb](https://github.com/lucascouts/claude-agent-acp-plus/commit/f925bfbc50efdb2abbad78dec85317d39803731a))


### Miscellaneous Chores

* **deps:** bump the actions group with 2 updates ([#88](https://github.com/lucascouts/claude-agent-acp-plus/issues/88)) ([869f275](https://github.com/lucascouts/claude-agent-acp-plus/commit/869f2758d5c91906ef116264c9f987d88bc63b36))

## [0.13.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.12.0...v0.13.0) (2026-09-05)


### Features

* **adapter:** report compaction and render /usage instead of inferring and forwarding ([fc6d4d8](https://github.com/lucascouts/claude-agent-acp-plus/commit/fc6d4d8daf6ad1ce448426feb228c4282ca07e22))
* **session:** the account is a session property, not an agent ([65e0a69](https://github.com/lucascouts/claude-agent-acp-plus/commit/65e0a69551918a3d731cfd6a143c7592f212cb40))


### Bug Fixes

* **attribution:** join a result to its turn by user_message_uuid ([a83e26c](https://github.com/lucascouts/claude-agent-acp-plus/commit/a83e26cd768eefab76b74bf2f0e4a14282481a27))

## [0.12.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.11.1...v0.12.0) (2026-09-05)


### Features

* **effort:** offer Ultracode in the effort picker ([704824c](https://github.com/lucascouts/claude-agent-acp-plus/commit/704824c3f89f6407a7d356a974e935865c97f491))


### Build System

* **deps:** take every shared pin to the registry's latest, cooldown waived ([389078a](https://github.com/lucascouts/claude-agent-acp-plus/commit/389078adfff6f38994eee9837c4c151b6d5fb911))

## [0.11.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.11.0...v0.11.1) (2026-09-05)


### Miscellaneous Chores

* **release:** let the changelog record the dependency work it never recorded ([#84](https://github.com/lucascouts/claude-agent-acp-plus/issues/84)) ([3d59466](https://github.com/lucascouts/claude-agent-acp-plus/commit/3d59466deb9322b6249de543765196af9d5136fe))

## [0.11.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.10.1...v0.11.0) (2026-09-05)


### Features

* **usage:** report every quota window from the structured usage report ([#82](https://github.com/lucascouts/claude-agent-acp-plus/issues/82)) ([0ae5149](https://github.com/lucascouts/claude-agent-acp-plus/commit/0ae51496692f81f75a65a4a01a6ed6f57f26b2d2))

## [0.10.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.10.0...v0.10.1) (2026-09-02)


### Miscellaneous Chores

* release 0.10.1 ([#74](https://github.com/lucascouts/claude-agent-acp-plus/issues/74)) ([eca4a98](https://github.com/lucascouts/claude-agent-acp-plus/commit/eca4a982cb97f218096e26d82e4ec5a316e1d87a))

## [0.10.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.9.0...v0.10.0) (2026-09-02)


### Features

* **acp:** defer steering while input is pending, and align the SDK ([71a6a64](https://github.com/lucascouts/claude-agent-acp-plus/commit/71a6a64c63a1587ff9ffb442551c88f4cab6bfd0))


### Bug Fixes

* **tools:** parse a TaskList line in linear time ([#73](https://github.com/lucascouts/claude-agent-acp-plus/issues/73)) ([1ed41b0](https://github.com/lucascouts/claude-agent-acp-plus/commit/1ed41b03e1872531a55e65ba4c991310e4a75d1c))

## [0.9.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.8.1...v0.9.0) (2026-08-27)


### Features

* port upstream v0.70.0 — permissions extracted into modules, session titles, task-plan persistence ([68777a7](https://github.com/lucascouts/claude-agent-acp-plus/commit/68777a73c4f450ba926a1e8b5cd913add11bed1b))

## [0.8.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.8.0...v0.8.1) (2026-08-23)


### Bug Fixes

* drop claude-code-guide from the built-in agent roster ([36a9ac6](https://github.com/lucascouts/claude-agent-acp-plus/commit/36a9ac6fb5122f8c52145f544ca6d27cf2da7d51))
* **test:** accept the SDK's requestId in the dialog callback options ([5d823b5](https://github.com/lucascouts/claude-agent-acp-plus/commit/5d823b503d3cf5b16cb0dff72fa6be75b50e7c3b))

## [0.8.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.7.0...v0.8.0) (2026-08-23)


### Features

* **ci:** attest release-PR checks locally with act and commit statuses ([12a2fa8](https://github.com/lucascouts/claude-agent-acp-plus/commit/12a2fa861154a4789394c9a08ce1553c3ca24413))


### Bug Fixes

* **ci:** attest gitleaks by running its scan, not by waiving its job ([65f8079](https://github.com/lucascouts/claude-agent-acp-plus/commit/65f8079fca985b80c5a62ed57292bedacbe0f7bf))
* **ci:** calibrate the environmental gaps against a real act run ([e47b149](https://github.com/lucascouts/claude-agent-acp-plus/commit/e47b1496e617417ec31daae906bfa39822743176))
* **ci:** require the PR head commit before attesting anything ([957a582](https://github.com/lucascouts/claude-agent-acp-plus/commit/957a582fce9a5bf6838f5ff9fc683f35d2548875))

## [0.7.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.6.0...v0.7.0) (2026-08-07)


### Features

* port upstream v0.66.0 — reliable goal publication with the set action ([#48](https://github.com/lucascouts/claude-agent-acp-plus/issues/48)) ([9e87cd2](https://github.com/lucascouts/claude-agent-acp-plus/commit/9e87cd297988a6ca1429277de9390fee500157de))

## [0.6.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.5.2...v0.6.0) (2026-08-07)


### Features

* port upstream v0.65.0 — provider-neutral ACP goal extension ([0f4fd18](https://github.com/lucascouts/claude-agent-acp-plus/commit/0f4fd181579edf06d383df0b008e4ba7faf76682))

## [0.5.2](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.5.1...v0.5.2) (2026-08-06)


### Bug Fixes

* **permissions:** keep the Always Allow scope visible in the option label ([e931b06](https://github.com/lucascouts/claude-agent-acp-plus/commit/e931b06d58b60d39d2f5d2bdabc4672473870a41))

## [0.5.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.5.0...v0.5.1) (2026-08-05)


### Bug Fixes

* **deps:** resolve 7 advisories via security overrides ([#40](https://github.com/lucascouts/claude-agent-acp-plus/issues/40)) ([c7cb7a7](https://github.com/lucascouts/claude-agent-acp-plus/commit/c7cb7a73c50795cdb21d209d08c3663db0dbed3a))

## [0.5.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.4.0...v0.5.0) (2026-08-01)


### Features

* prune the fallback and sync upstream v0.64.0 (port from fork) ([f0b30f9](https://github.com/lucascouts/claude-agent-acp-plus/commit/f0b30f9d6f3c9c22aa41e874f9503e8b70309c43))

  **`ACP_ASKUSERQUESTION_FALLBACK` no longer exists.** The AskUserQuestion
  permission fallback is gone entirely — the module, its two suites, and all
  four wiring sites, which return to upstream's own wording. It was added when
  Zed gated `elicitation.form` behind its acp-beta flag; Zed now advertises form
  elicitation unconditionally, so the code was unreachable in the only client
  that consumed it. Setting the variable has no effect, because nothing reads
  it. A client that does **not** advertise form elicitation no longer sees the
  AskUserQuestion tool at all — upstream's stance.

  Upstream v0.64.0 closes a five-release gap (v0.59.0 → v0.64.0). The
  user-visible win is upstream #894: session creation and model switching lose
  a ~15 s stall.


### Bug Fixes

* **deps:** pin brace-expansion to 5.0.8 to clear GHSA-mh99-v99m-4gvg ([38b8de3](https://github.com/lucascouts/claude-agent-acp-plus/commit/38b8de316799df5bb2358b73a8b7d99e493f39e1))
* **rewind:** report link-safety refusals instead of claiming full success (port from fork) ([10ac37a](https://github.com/lucascouts/claude-agent-acp-plus/commit/10ac37ad2dd56bd13448e7753eec1c2bdc878dc6))

  SDK 0.3.220 added `RewindFilesResult.skippedLinks`, a count of tracked files
  the SDK did **not** restore — a symlink, hard link or other non-regular file
  sits at the tracked path, the parent directory no longer resolves where it
  pointed, or the backup could not be safely read. The adapter ignored it, so
  `/rewind <n>` reported the same unqualified success whether every file was
  restored or half of them were silently refused. It now says so: `1 file was` /
  `N files were left unchanged for link safety.` A rewind that refused nothing
  is byte-identical to before.


### Security

* the project's own ReDoS fix is reverted, superseded upstream ([f0b30f9](https://github.com/lucascouts/claude-agent-acp-plus/commit/f0b30f9d6f3c9c22aa41e874f9503e8b70309c43))

  The polynomial-ReDoS rewrite shipped in 0.4.0 (CWE-1333, in subagent trailer
  stripping) is removed in favour of upstream's own fix in v0.60.0
  (agentclientprotocol/claude-agent-acp#879); our report, issue #893, is closed.
  The vulnerability remains fixed — the implementation is now upstream's rather
  than ours, which is what keeps `src/tools.ts` byte-identical to upstream and
  out of every future sync's conflict set.

  **Two observable behaviours change, both conservative — upstream truncates
  less:**

  - `<usage>` stripping now anchors on the **last** opening marker rather than
    the first. A report that merely quotes `<usage>` earlier in its text keeps
    that quote, instead of having everything from it onward removed.
  - The `agentId:` trailer must now occupy a **whole final line** to be
    stripped. A report mentioning `agentId:` mid-line keeps that text, where the
    previous implementation located the trailer from the last `(` and truncated
    there.

  A fork-owned test suite pins both divergences so a future sync cannot silently
  reintroduce the old semantics.

## [0.4.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.3.0...v0.4.0) (2026-07-19)


### Features

* port upstream v0.59.0 (configurable LLM providers, subagent fixes) ([#14](https://github.com/lucascouts/claude-agent-acp-plus/issues/14)) ([dd7dc4d](https://github.com/lucascouts/claude-agent-acp-plus/commit/dd7dc4d6a9c0aa54db4b438d46c378770e8e28e5))


### Security

* remove polynomial ReDoS (CWE-1333) in subagent trailer stripping ([#14](https://github.com/lucascouts/claude-agent-acp-plus/issues/14)) ([dd7dc4d](https://github.com/lucascouts/claude-agent-acp-plus/commit/dd7dc4d6a9c0aa54db4b438d46c378770e8e28e5))

  The `<usage>` / `agentId:` trailer patterns inherited from upstream v0.59.0
  were tail-anchored but not start-anchored, so the engine retried from every
  position — O(n²) on text repeating an opening token, which a subagent can
  echo verbatim into the `tool_result` its report is parsed from. Rewritten
  with index matching (constant-time on the same input), semantics verified
  identical against the original on 200k randomized cases.

## [0.3.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.2.0...v0.3.0) (2026-07-11)


### Features

* sync with upstream claude-agent-acp v0.58.1 ([84e291f](https://github.com/lucascouts/claude-agent-acp-plus/commit/84e291f8151ea222f8f445b7abfadb3a9b8633a9))

## [0.2.0](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.1.1...v0.2.0) (2026-07-08)


### Features

* parity round 2 (port from fork) ([217011a](https://github.com/lucascouts/claude-agent-acp-plus/commit/217011a55b120735235600a83ab422ce26821473))

## [0.1.1](https://github.com/lucascouts/claude-agent-acp-plus/compare/v0.1.0...v0.1.1) (2026-07-08)


### Miscellaneous Chores

* **package:** describe the fork's value in the npm listing ([05cf597](https://github.com/lucascouts/claude-agent-acp-plus/commit/05cf59794f7ae365d83d063acbab001bf1409eaa))

## 0.1.0 (2026-07-08)

Initial release of `@lucascouts/claude-agent-acp-plus`, rebased on upstream
[claude-agent-acp](https://github.com/agentclientprotocol/claude-agent-acp)
v0.57.0.

### Highlights

- Refusal-fallback consent dialog inherited from upstream v0.55.0.
- AskUserQuestion permission fallback (multiSelect → checkbox).
- Dynamic agent name derived from package.json.
- Dependencies at latest workable versions: all devDependencies at registry
  latest; runtime SDKs kept at the upstream v0.57.0 pins after breakage
  attribution.
