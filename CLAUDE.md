# CLAUDE.md — cc-hud 项目指令

## 项目概述

cc-hud — 精简的 Claude Code 与 Antigravity CLI (`agy`) 状态栏插件：平时一行，显示模型名称、思考深度（effort）、上下文用量、速率限制（5h / 7d / spend cap）、顶级模型周用量、工作区（目录 · 分支）；有子代理运行时多出第二行列出它们。另提供 Codex CLI 原生 footer 的一次性预设（见下文「Codex CLI 原生 footer 预设」）。

面向 AI agent 的英文参考在 `AGENTS.md`（运行契约、读写的文件 / 进程 / 网络端点、环境变量、验证与调试步骤、改代码要守的不变量）。改动行为或接口时，README / AGENTS.md / 本文件一起更新。

## 技术栈

| 层级 | 技术 |
|------|------|
| 语言 | TypeScript（strict） |
| 运行时 | Node.js ≥ 18 |
| 构建 | tsc（ESM, ES2022） |
| 依赖 | 零外部依赖，仅 Node.js 内置模块；开发依赖（typescript、@types/node）在 package.json 钉死确切版本，**仓库不放锁文件**（`package-lock.json` 等已 gitignore，CI 用 `npm install`）：仓库根就是插件根，插件带锁文件时 Claude Code 每次安装 / 更新都会跑 `npm ci`（含 devDependencies，2.1.330 实测），给每个用户的插件缓存塞约 26MB 的 typescript |
| 测试 | node:test（内置；`npm test` 经 scripts/test.cjs 显式枚举 ts/cjs） |
| 配色 | Catppuccin Mocha（ANSI 256 色） |

## 项目结构

```
.claude-plugin/plugin.json  — Claude Code 插件清单
commands/setup.md           — 安装配置命令（v0.5.0+ 写 launcher 到 <cfg>/bin/；cfg = $CLAUDE_CONFIG_DIR 或 ~/.claude）
src/
  index.ts                  — 入口：stdin → 解析 → 渲染 → stdout（全程只写一次 stdout；异常和 2s 超时路径都输出仅含 stdin 数据的行；兼容 Claude Code 与 Antigravity CLI `agy` 的 stdin 协议：`model.effort`、`quota` 剩余比例转已用、`subagents` 数组、`terminal_width`、`vcs`；这些 agy 字段只在 `product` 以 `antigravity` 开头时读取（isAntigravity，不按字段形状猜），Claude Code 载荷即使带了同名字段也照旧走 transcript / git / rate_limits / COLUMNS，tests/index.test.ts 有用例钉住；`agy` 模式下跳过 Claude transcript 和 `ANTHROPIC_*` 采集器避免串味）
  stdin.ts                  — 解析 stdin JSON（非普通对象一律视为 {}）
  transcript.ts             — 思考深度（effort）来自 transcript 尾部 64KB；活跃 agent 来自 <session>/subagents/agent-*.meta.json（Claude Code 异步启动 agent 时写入，结束时标 finished；15 分钟无心跳视为死亡），旧版同步 agent 仍走 transcript；每个 agent 的实际模型 / 深度读它自己的 agent-*.jsonl（api-request 的 params.model / output_config.effort 或 assistant 行；尾部 64KB 优先，读不到再读头部 256KB；meta.pickedEffortModel 是父会话模型，不能用）
  render.ts                 — 紧凑渲染（1/8 精度进度条 + ANSI 颜色；自由文本先剥控制字符）。主行不含 agent；有 agent 运行时在主行后加 `\n` 输出第二行 `◐ General×3 · Explore×2 [Haiku 5.5·Med] · Plan [Low] +2`：整行一个 ◐、条目间 ` · `；啰嗦的内置类型用别名（general-purpose → General、claude-code-guide → Guide、web-fetch → Fetch、statusline-setup → Statusline），去掉插件命名空间，首字母大写，24 字符上限；标签只写与主会话不同的部分（模型和深度都相同不显示，仅深度不同只写深度，无模型 / inherit 视为主会话模型）；同名 + 同标签合并 ×N；宽度预算 = COLUMNS − 8（Claude Code 两侧留白 4 + setup 写的 padding 2×2），读不到 COLUMNS 按 100 列，放不下的折叠成 +N，第一条必显示。主行按同一预算收缩（fitMainLine）：按 SHRINK 顺序逐步放弃直到放得下——次要限额的倒计时 → 7d 倒计时 → 5h 倒计时 → 进度条 10 格变 5 格 → 只留百分比 → 分支名中间截断（≥ 12 字符）→ 目录名同理 → (1M) → 未知限额窗口 → 顶级模型周用量 → 分支 → 深度 → 工作区 → extra；然后从后往前把其实不需要的步骤收回（最有价值的先），仍被截断的名字长到剩余空间；模型名、上下文百分比、5h / 7d / spend 百分比永不丢；宽度按显示列算（CJK / emoji 算 2 列）；读不到 COLUMNS 时主行完整输出
  model.ts                  — 模型名美化（claude-opus-4-7[1m] → Opus 4.7 (1M)）
  git.ts                    — 工作区段：目录名 + 分支 + 脏标记（两次 git 调用并发，每次默认 1500ms 预算；`CC_HUD_GIT_TIMEOUT_MS` 可改：正整数，钳制到 100–1900，未设 / 空 / 非数字 / ≤ 0 用默认值，每次调用时读取（gitTimeoutMs）；--no-optional-locks；status 失败或超时 = 未知，不当 clean）
  claude.ts                 — 顶级模型周用量（OAuth usage API）：tick 只读缓存，网络全在 refresh.ts；缓存值所属的周窗口已重置（cache.outlived）→ 整段不显示，不拿上一周期的百分比加 ~ 充数
  refresh.ts                — 分离式刷新子进程入口（node refresh.js <kind>，15s 预算 = Keychain 1.5s + 原生 fetch 6s + curl 6.5s 的最坏情况之上，拉取后写缓存）
  cache.ts                  — 缓存约定：~/.cache/cc-hud/<name>.json、原子写；两种纪律：detached（serveCache：tick 只读 + spawn 刷新子进程，TTL / 冷却 / stale 判定）与 inline（cachedInline：采集器 tick 内拉取，失败退回旧值并记 failTs，30s 内不重试；30 分钟没拿到新值标 stale → 渲染加 ~）；两者返回值都带 okTs = 实际拉到数据的时间；outlived(resetsAt, okTs)：重置时间已过、且数值是在重置前拉到的（okTs < resetsAt）= 属于上一个窗口，claude.ts / mmx.ts 据此丢弃；拉取时重置时间就已在过去的算服务端当下的说法，保留
  http.ts                   — JSON GET：fetchJson（刷新子进程用，每种传输 6s 预算——本地代理光 TLS 握手就可能超过 2s，2026-12 实测 2.1–2.4s，原先的 2s 预算下每次刷新都超时）配了代理只走 curl（Node fetch 不认代理，先试就会带着 token 直连），curl 失败不回退；无代理时原生 fetch 优先，传输失败或 WAF 403 回退 curl。fetchJsonNative（采集器用）仅原生 fetch，INLINE_TIMEOUT_MS = 1.2s，不起 curl
  env.ts                    — 布尔环境变量开关（"" / "0" / "false" 视为关）
  balance.ts / glm.ts / mmx.ts  — DeepSeek / GLM / MiniMax 余额或配额采集：只剩后端判定 + 响应解析，缓存与拉取走 cache.cachedInline + http.fetchJsonNative（未命中时 tick 内拉取，1.2s 预算，失败退回旧值）；mmx 的 5h / 7d 各自判断 outlived，已重置的那个窗口留空，两个都重置则整体为 null
  types.ts                  — 类型定义
  cli.ts                    — npm bin 入口：无参数走 index.ts（TTY 上打印帮助）；`<action> agy` / `<action> codex` 分发到对应配置命令；--help / --version
  agy.ts                    — Antigravity CLI (`agy`) statusLine setup / check / restore（只改 `~/.gemini/antigravity-cli/settings.json` 的 `statusLine`，不写 `padding`，单字段备份 `cc-hud-agy.json` 0600，拒绝覆盖用户事后手动修改；已打开的 `agy` 会话可跑 `/statusline on` 或重开生效；`agy` 只按订阅返回 `quota` 桶，如 Free / AI Plus 仅 weekly → 只显示 `7d`，Pro / Ultra / Team 含 `5h` + `7d`，可用 `/usage` 核对；Windows `agy 1.6.2` 实测读 `~/.gemini/antigravity-cli/settings.json` 并经 `cmd /c` 执行）
  codex-rpc.ts              — 临时 `codex app-server --stdio`：版本门槛、JSON-RPC、readUserLayer / writeUserLayer、10s 超时、退出即杀
  codex.ts                  — Codex footer setup / check / restore（只改 tui.status_line，单字段备份 cc-hud-native.json）
  codex-theme.ts            — 可选主题：tui.theme + status_line_use_colors，主题文件按 sha256 跟踪刷新，独立备份 / 恢复
scripts/launcher.cjs        — 稳定路径 launcher（setup 复制到 <cfg>/bin/cc-hud-launcher.cjs；找不到插件时打印一行提示而非空白）
scripts/test.cjs            — npm test 运行器：显式枚举 tests/*.test.{ts,cjs} 并开 type stripping
plugin.json                 — Codex 插件清单（根目录；版本号与另外三处一起 bump）
skills/codex-setup/SKILL.md — Codex onboarding skill（跑 dist/cli.js … codex）
assets/cc-hud.tmTheme       — 可选 Codex 主题文件
dist/                       — 编译输出（提交到仓库，CI 校验与 src 同步）
tests/*.test.ts(.cjs)       — node:test 单元 + 端到端测试（render / model / transcript / git / http / cache / env / claude / balance / glm / mmx / launcher / index / agy / codex；codex-live 需 CC_HUD_CODEX_LIVE_TEST=1；fixtures/fake-codex.cjs 模拟 app-server；测试里现写的可执行脚本要先执行一次再计时——macOS 首次执行新文件要审查，空闲约 125ms、高负载超 1s（2026-12 实测），这段时间算在 git 预算（默认 1500ms）里：挂死的假 git 可能还没装上 trap 就被杀掉，慢的假 git（git.test.ts 里 sleep 0.9）会被误判超时，所以 index.test.ts / git.test.ts 的假 git 都先用 `--warm` 预热；查负载敏感的用例就同时跑 4 个 `node scripts/test.cjs`，2 个不够）
.claude-plugin/marketplace.json — marketplace 入口（`/plugin marketplace add WaterTian/cc-hud` 读它；发版时和 plugin.json 一起 bump）
.github/workflows/ci.yml    — CI：ubuntu / windows / macos × node 22 / 24 测试矩阵 + dist 同步检查 + node 18 / 20 运行时 smoke
.github/ISSUE_TEMPLATE/     — issue 表单（bug_report.yml / feature_request.yml）+ config.yml（安全问题引到私密漏洞报告）
CONTRIBUTING.md             — 贡献说明（英文）：加段 / 后端 / 网络请求 / 依赖先开 issue；要守的不变量指向 AGENTS.md
SECURITY.md                 — 安全策略（英文）：涉及的凭据与配置、走 GitHub 私密漏洞报告（仓库设置里已开启），不写邮箱
AGENTS.md                   — 面向 AI agent 的英文参考（运行契约 / 文件与网络 / 环境变量 / 验证与调试 / 不变量），与本文件同步维护
scripts/ds-balance-cache.sh — DeepSeek 余额写成一行文件给 CC_HUD_EXTRA_FILE 的示例脚本
scripts/mmx-debug.mjs       — MiniMax 配额接口调试脚本（不进 src）
preview.html / cc-hud-preview.{svg,png} — README 顶部预览图源文件与产物（图里不写版本号，发版不用重出图；图变了再改 README 里的 ?v= 缓存参数）。PNG 是 SVG 的静帧：把 SVG 内联进一个 900×350 的页面，脚本里 `svg.pauseAnimations(); svg.setCurrentTime(4.8)`（4.8s 时各进度条停稳、agent 行全显），用 headless Chrome `--force-device-scale-factor=2 --window-size=900,350 --screenshot` 截成 1800×700，再用 Pillow `save(optimize=True)` 重存（约 127KB）。preview.html 是更早的旧设计，不是 PNG 的来源
```

## 数据流

```
Claude Code → stdin JSON → cc-hud → stdout → 状态栏
           ↘ transcript JSONL（尾部 64KB → 思考深度 effort）+ <session>/subagents/*.meta.json（活跃 agent）+ agent-*.jsonl（各 agent 的模型 · 深度）
           ↘ git symbolic-ref / status（目录 · 分支*，每次调用 1500ms 预算，CC_HUD_GIT_TIMEOUT_MS 可改）
           ↘ ~/.cache/cc-hud/claude-plan.json（只读；过期则 spawn detached refresh.js 后台拉取写回）

Antigravity CLI → stdin JSON（product: antigravity，agy 只按这个字段判定）→ cc-hud → stdout → 状态栏（读 model.effort / quota / subagents / terminal_width，跳过 Claude transcript 与 ANTHROPIC_* 采集器；仅 vcs.type === git 时调 git）
Antigravity 配置（仅显式命令）：cc-hud setup|check|restore agy → 原子更新 ~/.gemini/antigravity-cli/settings.json 的 statusLine（备份 cc-hud-agy.json，0600，不写 padding）

Codex（仅显式命令，与 tick 无关）：cc-hud <action> codex → 临时 codex app-server --stdio → config/read → config/batchWrite → $CODEX_HOME/config.toml（只动 tui.status_line / tui.theme / tui.status_line_use_colors）
```

## 性能与稳定性

- **无状态** — 每次调用都是独立进程，无内存泄漏风险
- **尾部读取** — 只读 transcript 最后 64KB，不全量解析；运行中的子 agent 各读自己 agent-*.jsonl 的尾部 64KB（无模型记录时再读头部 256KB，实测单个 < 1ms）
- **字符串预过滤** — 只对含 `"Agent"` / `"tool_result"` / `"effort"` 的行做 JSON.parse（assistant 行基本都带 effort，省掉的主要是 user / progress 等行）
- **2s 硬超时** — setTimeout + unref()，超时先输出仅含 stdin 数据的行再退出，不阻塞 Claude Code 也不留空白；第三方采集器的 inline fetch 预算 1.2s，超时只丢该段不丢整行，失败后 30s 冷却不每 tick 重试；git 每次调用预算默认 1500ms（两次并发，所以也是工作区段的最坏耗时；Windows 上单次 git 实测 0.7–1.3s，原来的 800ms 会让分支消失），超时只丢分支 / 脏标记（`?`），`CC_HUD_GIT_TIMEOUT_MS` 可调到 100–1900，上限留在 2s 硬超时之内
- **只写一次 stdout** — Claude Code 把 stdout 的每一行都显示成状态栏的一行，所以唯一允许的第二行是 render 输出的 agent 行（仅 agent 运行时）；主行在有无 agent 时完全相同；emit 用 writeSync 同步写（macOS / Windows 的管道是异步的，超时路径紧接着 exit），异常路径输出 stdin 能算出的部分，最差 `[Claude]`
- **所有 IO try-catch** — 失败静默降级，不崩溃
- **按终端宽度收缩** — 宽度主要来自 COLUMNS 环境变量（Claude Code 为状态栏命令设置；进程没有 TTY，不要用 stty / tput）；`agy` 载荷在 `COLUMNS` 未设置时回退 stdin `terminal_width` 并预留 4 列（Claude Code 预留 8 列）；新增段要在 render.ts 的 SHRINK 里排位置
- **tick 内零网络（官方后端）** — claude.ts 只读缓存，网络请求全部由 detached 刷新子进程完成；OAuth usage 接口的 WAF 会 403 拦截 Node TLS 指纹，需 curl 回退（2026-07 实测）

## Codex CLI 原生 footer 预设

- 定位：一次性把 Codex **自己的** footer 配成近似 Claude HUD 的信息集（模型/深度 → 上下文已用 → 5h/周额度剩余 → 项目 → 分支），之后由 Codex 原生负责数据、刷新、配色。没有常驻进程、hook、MCP、transcript 扫描或额外额度请求；不用 `-c` 包装正常启动（会绕过 Codex 的共享 daemon）。
- 入口：npm bin 指向 `dist/cli.js`。无参数 + stdin 管道 = 原来的 Claude 渲染器；无参数 + TTY 打印帮助。`cc-hud setup|check|restore|theme|restore-theme codex`、`--help`、`--version`。Claude 的 launcher 直接跑 `dist/index.js`，不经过 cli，零影响。
- 配置通道（`codex-rpc.ts`）：临时起 `codex app-server --stdio`，`config/read` → `config/batchWrite`（`expectedVersion` 防并发）→ 回读校验；10s 总超时，SIGTERM 后 500ms SIGKILL；忽略服务端通知和服务端发起的请求；error body 不回显（可能含私密配置）。要求 Codex ≥ 0.166.0，找不到 / 版本过低分别报错；`CC_HUD_CODEX` 指定可执行文件或 npm `bin/codex.js`。
- footer（`codex.ts`）：只改 `tui.status_line`；单字段备份 `$CODEX_HOME/cc-hud-native.json`（`{schema, previous, applied}`，0600）。幂等；用户事后改过 → setup / restore 都只报告不覆盖；"我们的"= 当前预设或上次 applied 的预设，所以发版换预设后 restore 仍能还原（setup 会把 `applied` 刷新为新预设）。setup / 已配置的 check 会提示限额颜色由主题决定，与剩余百分比无关，并提示可选主题。
- 主题（`codex-theme.ts`，可选）：装 `assets/cc-hud.tmTheme` 到 `$CODEX_HOME/themes/cc-hud.tmTheme`，设 `tui.theme` + `tui.status_line_use_colors`，备份 `cc-hud-theme.json`（含安装文件 sha256 `asset`：新版本只覆盖自己装的文件，用户改过的拒绝并提示删除路径）。即使配置已匹配，也记录原值和文件哈希，保证后续主题升级可用；升级后需再运行 `theme codex` 刷新已装文件。旧名 `cc-hud-mocha` 视为自己的。限额字段为固定中性青绿色，不表示余量健康；主题会连带改代码高亮，所以独立于 setup。
- 失败处理：报错不代表自动回滚；备份、已安装的主题文件或已保存的用户层字段可能保留（例如被其他配置层覆盖）。根据报错重试或执行对应 restore。
- 分发：根 `plugin.json`（Codex 插件清单）+ `skills/codex-setup/SKILL.md`（onboarding skill；Claude Code 也会把它当 skill 载入，描述里已注明 Claude 用 /cc-hud:setup）；复用现有 marketplace 仓库。`codex plugin marketplace add WaterTian/cc-hud` → `codex plugin add cc-hud@cc-hud`；`marketplace upgrade` 同步更新已装插件，新会话生效。
- 视觉边界：Codex 额度显示**剩余**、Claude 显示**已用**；Codex 把 5h / weekly 映射到语法主题的 `constant.language`（回退 `storage.type`），按字段固定取色，不按百分比变色，因此原主题可能把 `93% left` 显示为红色。cc-hud 主题把 `constant.numeric` 的绿色与限额 scope 分离，将限额改为中性青绿色；`1% left` 与 `93% left` 仍同色。分隔符 / 配色由 Codex 控制，无进度条；`/compact` 期间可能短暂显示 0%。
- 测试：`tests/codex.test.ts` 用 `tests/fixtures/fake-codex.cjs` 模拟 app-server（挂死 / 并发 / 写失败 / 版本开关）；`CC_HUD_CODEX_LIVE_TEST=1 npm test` 加测真实 Codex（隔离 CODEX_HOME、离线 provider），需本机 Codex ≥ 0.166.0。`npm test` 经 `scripts/test.cjs` 显式枚举 ts/cjs 测试并开 type stripping。

## 发版流程

无脚本，手动四步（dist 已进库，`npm test` 内含 build）：

1. bump 四处版本号：`package.json` / `.claude-plugin/plugin.json` / `.claude-plugin/marketplace.json` / root `plugin.json`
2. `npm test` 全过，`git diff -- dist/` 已随源码一起变更
3. 单 commit（标题带 `(vX.Y.Z)`）→ `git tag vX.Y.Z` → `git push origin main && git push origin vX.Y.Z` → `gh release create vX.Y.Z --notes-file <notes>`
4. `npm publish`（npm 包名 **`cc-hud`**，唯一维护者 watertian）。`@watertian/cc-hud` 停在 0.9.4 并已废弃，不要再往那个名字发
5. 核对：`https://registry.npmjs.org/-/package/cc-hud/dist-tags` 的 `latest` 变成新版、`/cc-hud/<版本>` 的 `dist.shasum` 与 publish 日志一致。刚发完几分钟内 latest 还是旧版、版本页 404 都是 registry 处理延迟，不要重发

插件用户走 Claude Code marketplace（`/plugin marketplace add WaterTian/cc-hud`），与 npm 发布互不影响；README 的 npm 徽章 / Via npm 段指向 `cc-hud`。

## 环境

- Windows 11，运行时使用 Node.js，不要使用 Bun（内存崩溃问题）
- Claude Code 的安装方式已不再影响运行时（2026-12-09 核实）：从 2.1.113 起 npm 包的 `bin` 也是原生二进制（`bin/claude.exe` + 各平台 optionalDependencies，2.1.112 还是 `cli.js`），`npm i -g @anthropic-ai/claude-code` 不再等于“跑在系统 Node.js 上”
  - 项目起因：原生安装器内嵌的 Bun 在 Windows 上频繁 `pas panic: deallocation did fail`（anthropics/claude-code#42998）。其中一个成因是 Bun 的 GC 写屏障缺失，已在 Bun 1.4.0 修复（oven-sh/bun#31409）；是否唯一成因未确认，Windows 上其他 Bun 崩溃仍有人报
  - README 的「Why CC-HUD?」和 Windows 提示已按此改写：不再建议“改用 npm 版”，不再把这个崩溃写成现存已知 bug
