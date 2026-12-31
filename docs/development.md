# 本地开发与验证

<a id="member-stage"></a>

## 9.10 本机独立测试站

[测试宿主](../internal/app/member_stage_test.go)只编入 Go 测试二进制。先按下节准备本机 PostgreSQL 测试库和前端依赖，设置仅指向测试库的 `TEST_DATABASE_URL`。两个模式每次启动分别创建随机 schema，运行 Goose 和 River 迁移。站点运行 4 小时或在终端按 Ctrl+C 正常结束，测试框架随后回收本次 schema 和临时构建目录。数据库服务由启动者管理。

在仓库根目录使用 PowerShell 启动演示模式。

```powershell
$env:SEAT_MEMBER_STAGE = "demo"
try {
  go test -timeout 4h15m -run '^TestMemberStage$' -count=1 -v ./internal/app
} finally {
  Remove-Item Env:SEAT_MEMBER_STAGE
}
```

看到 `Member stage ready` 后，在本机访问 [SeAT 演示站](http://127.0.0.2:5210/)。只监听回环地址，适合可信的本地开发机。无须输入密码。不要向公网映射或用于真实成员资料。演示账号、测试单据及写入范围见[成员区记录](ui/member-foundation.md)。在另一个终端从仓库根目录运行 `node web/tooling/member-stage-check.mjs` 检查初始数据和角色流程。贷款检查会创建并撤销一笔演示借款和一笔个人出借，检查超额担保的默认金额与角色权限。角色或订单已经改变时请重新启动一套测试数据。

[9.11.5 成员与训练检查](ui/member-foundation.md#member-organization-check) 会在演示库导入一套军团配装、替换该配装并生成一套技能方案。请使用新启动的演示站。清理只执行预览，不向游戏保存配装。

[9.11.6 运营检查](ui/member-foundation.md#member-operations-check) 在演示库更改一项奖励的库存与监控奖励单价。只在演示模式允许保存本地预警小时价格，真实授权测试站禁止此写入。两种模式均禁止外部密钥写入。

[9.11.7 系统管理检查](ui/member-foundation.md#member-administration-check) 在新演示库创建“同步联调”角色，并为演示账号授予再撤销该角色。此检查需要初始数据。同步重试与邮件、QQ 渠道写入由浏览器回放，无需真实凭证。

[9.12.1 新旧功能对照](ui/member-parity.md) 随主脚本运行 [member-parity-check.mjs](../web/tooling/member-parity-check.mjs)。管理员在桌面和手机视口依次打开 28 条路由，普通成员直达受限页面。QQ 入群及预警配置均在浏览器内回放，不使用外部服务凭证。

[9.12.2 后端联调](ui/member-integration.md) 另用一次性 PostgreSQL 与本地 HTTP 服务验证真实设置的版本冲突、重读、入群和钱包字段。演示模式允许管理员保存本地 QQ 群列表，独立 EVE 模式拒绝这项写入。两个模式均不开放真实群审批或发消息。测试命令和模拟范围见联调记录。

[9.12.3 生产配置联调](ui/member-integration-9123.md)在同一隔离环境验证 QQ 入群状态筛选、预警接入和联盟 PAP 历史快照。页面对照脚本另含同步失败、有无快照和恢复成功的回放。

**专用 EVE 应用**

使用单独的浏览器配置和测试用 EVE 开发者应用，回调为 `http://127.0.0.1:5211/api/v1/eve/callback`，权限见[登录指南](integrations/seat-login-scopes.zh-CN.md)。不要改生产回调。

Windows 下在 PowerShell 7 设置好测试用的 `TEST_DATABASE_URL` 后，可直接从仓库根目录运行 `./scripts/start-member-stage.ps1`。[本机启动脚本](../scripts/start-member-stage.ps1)先编译测试宿主，再在终端提示输入 Client ID 和 Client Secret。密钥输入时隐藏，仅传给本次测试进程。出现 `Member stage ready` 后访问 [EVE 登录测试](http://127.0.0.1:5211/login)。

其他环境可在当前终端单独注入 `SEAT_STAGE_EVE_CLIENT_ID` 和 `SEAT_STAGE_EVE_CLIENT_SECRET`，将上例模式改为 `eve` 后访问 [EVE 登录测试](http://127.0.0.1:5211/login)。缺少应用配置时启动失败，不自动切换到演示模式。仅普通登录成功跳转新版“我的角色”，合并、授权错误和其他流程保留原地址。此模式不预置管理员。加密密钥只在本次进程中存在。

两种模式均不启动常驻任务。演示模式只开放部分站内写入，真实登录模式仅开放登录、保存社区资料和退出等必要写入。QQ、邮件、真实 ESI 同步与真机仍需单独验收。

## 成员区浏览器联调

在仓库根目录运行。需要项目 Go 工具链、已安装的 web 依赖、PostgreSQL 测试库和本机浏览器。Windows 默认使用 Edge，其他系统使用 Playwright Chromium。可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定已安装的浏览器。

仅使用专用本地测试库。先在当前进程设置 `TEST_DATABASE_URL`，格式为 `postgres://<user>:<password>@127.0.0.1:<port>/<test_db>?sslmode=disable`，不接收其他主机或附加查询选项。以下是 PowerShell 示例。

```powershell
$env:SEAT_MEMBER_BROWSER = "1"
try {
  go test ./internal/app -run '^TestMemberBrowser$' -count=1 -v -timeout 12m
} finally {
  Remove-Item Env:SEAT_MEMBER_BROWSER
}
```

[测试宿主](../internal/app/member_browser_test.go)通过项目的数据库测试工具创建随机 schema，执行实际迁移和登录服务，仅监听回环地址。[浏览器用例](../web/tooling/member-browser.mjs)在临时目录构建 `member.html`，通过同源 HTTP 调用 Go 接口。测试使用合成账号和单据，不启动队列、机器人或真实同步。浏览器退出后由 Go 测试回收临时站点和测试 schema。未开启环境变量时此测试跳过。

[贷款办理页](ui/loan.md)默认显示「我的贷款」。桌面用例从记录标签切换到「出借记录」，手机用例从「更多贷款操作」切换。两者都在切换后核对出借空态，再返回「我的贷款」。未选中的记录不发起查询，隐藏面板的加载提示不能用来判断当前页是否就绪。

切换主角色后，用例等到角色列表标出主角色、账户菜单显示新主角色且角色按钮恢复可用，再刷新或继续操作。`GET /api/v1/identity/session` 返回 503 仍会使测试失败。排查时查看 `Session 503` 日志中的请求编号和可用的等待时长（毫秒）。接近 3 秒时优先检查数据库连接池和会话查询是否阻塞，不能仅凭页面路径判定原因。不要记录会话响应正文或 Cookie。

默认运行整站。只复测申请中心时，可在同一 PowerShell 进程里额外设置 `$env:SEAT_MEMBER_REQUESTS_ONLY = "1"`，完成后用 `Remove-Item Env:SEAT_MEMBER_REQUESTS_ONLY` 清除。这个子集先通过测试反馈奖励建立余额，然后复测兑换、福利及借贷，仍要求 `SEAT_MEMBER_BROWSER=1` 和隔离数据库。

多个数据库测试同时迁移或回收 schema 时，若测试库出现 SQLSTATE 53200，先串行运行（`go test -p 1`），或在专用测试实例提高 `max_locks_per_transaction`。

### 新版成员区候选包

从仓库根目录运行 `npm --prefix web run build:member`，产物只在 `web/.local/member-candidate/`。运行 `npm --prefix web run preview:member` 后，以终端显示的回环地址打开 `/member.html#/workspace`。预览使用原有 Vite API 代理，默认后端地址为 `http://127.0.0.1:8080`。预览包不包含演示登录页。需要模拟成员时使用上面的 Go 浏览器测试。

[9.12.4 验收记录](ui/member-candidate.md)列出入口和回退规则。普通构建仍只打包 `web/dist`。自建后端需要配置 `MEMBER_PREVIEW_ALL=true` 或 `MEMBER_PREVIEW_ACCOUNTS` 才能试用新版。隔离演示站自动允许测试账号，正式打包另见 [9.13 灰度指引](ui/member-preview.md)。仅看到 HTTP 200 不能证明新版已加载，需要核对 HTML 的 `data-live-member` 标记。有关本地 Nginx 和两份构建的切换测试，见 [9.12.5 复验命令](ui/member-rollout.md#rollout-local)。

## 本地模块配置

官方 QQ WebSocket 可选环境变量 `QQ_BOT_WS_MEMBER_EVENTS` 默认为 `false`。只有平台已授予群成员事件权限时才设为 `true`；无权限订阅可能导致网关连接被拒绝。详见 [官方 QQ 机器人](integrations/qq-official.zh-CN.md)。

LP 查询：在原 MODULES 中追加 lp（依赖 identity/access/eve），保持 SDE_WORK_DIR 活动 ZIP，按需设置 LP_HTTP_PROXY。无迁移与新 scope，见 [LP 指南](integrations/lp.zh-CN.md)。

在 `web` 目录运行 `npm run build`，经类型检查和 Vite 构建后生成 12 个中英文公开页面、成员壳 `app.html`、`robots.txt`、`sitemap.xml` 与 `llms.txt`。单独运行 `vite build` 会跳过预渲染。`npm run preview` 对成员路径使用应用壳，生产路由同步使用 `deploy/edge-https.conf`，见[首页说明](ui/homepage.md)。

普通构建离线读取[已校验的军团战绩](../web/src/lib/public-combat.json)。[发布脚本](../scripts/build-release.mjs)为前端构建设置 `SEAT_REFRESH_PUBLIC_COMBAT=1`，也可在本地构建时显式设置。此时[快照加载器](../web/tooling/public-combat-snapshot.mjs)在渲染前向官网匿名请求一次 `/api/v1/eve/public/activity`，12 秒超时。只有通过[战绩校验](integrations/public-corporation.zh-CN.md)且不早于仓库快照的数据才会用于本次构建。刷新失败时保留仓库快照和原时间，仓库快照损坏时构建失败。中英文共用同一份结果，React 渲染全程离线，构建日志输出快照的 UTC 时间。

联盟 PAP 可由独立香港主机采集，本站经私网读取；本地仍可使用同机示例地址。配置、完整采集验证和恢复步骤见 [WinterCo PAP 接入](integrations/winterco-pap.zh-CN.md#独立采集主机迁移)，常驻服务模板为 `deploy/seat-pap.service`。

意见反馈：备份后迁移至 Goose 96/River 当前版本，在原 MODULES 清单追加 feedback（保留 identity/access 及依赖），同步发布前后端，入口 /feedback。无新密钥/ESI scope；已有记录后保留 schema 和合并参与方，不能直接回退旧程序。见[指南](integrations/feedback.zh-CN.md)。

快递服务在原 MODULES 清单追加 courier（依赖 identity/access，保留其依赖），同步部署前后端后访问 /courier。无额外数据库迁移、密钥或 EVE scope；报价调用固定 https://hallogistics.space。停用移除 courier 并重启，不删数据。见[快递指南](integrations/courier.zh-CN.md)。

`COURIER_HTTP_PROXY` 可选，用于快递服务独立的 HTTP(S) CONNECT 出站代理；为空沿用标准环境。仅服务端读取，不能从前端更改，不影响 ESI/SSO，错误配置失败关闭。

## 模块启用提示（历史引入版本）

当前迁移统一运行 `npm run db:migrate` 到仓库最新版本（现为 Goose 46，同时维护 River），不要把下列功能首次引入版本当作升级终点。`MODULES` 按实际需要追加并保留依赖；示例未默认启用 welfare，使用福利时显式添加。

### PAP 要求配置（首次 Goose 43）

新增 attendance 私有全局配置及审计表；先备份数据库/配置，再运行 npm run db:migrate 并重启 API。新界面需要新接口，不更改会话或现有 PAP/币流水。规则和验证范围见 [考勤指南](integrations/attendance.zh-CN.md)。生产版本仍以 [项目状态](project-status.md) 为准。


## 本地审批中心

MODULES 增加 approval 即启用统一管理入口 /approvals，并保留需要的 welfare/exchange 来源模块。无额外迁移、scope 或会话清理。后端构建并重启、前端构建后生效；Vite preview 使用 web/dist。未启用 approval 时原管理入口保留作为兼容回退。见[审批中心指南](integrations/approval.zh-CN.md)。

本地物品估价模块：在原 MODULES 清单添加 market（依赖 identity/eve/access），备份后执行 npm run db:migrate（Goose 36），重启后在“财务与工具 → 物品估价”使用。默认统一比例 100%，仅站点管理员可配置；不触发福利付款。见[指南](integrations/market.zh-CN.md)。

## 本地 ISK 钱包

备份后 `npm run db:migrate` 升级 Goose 33/34，向现有 `MODULES` 追加 `wallet` 并重启 API、重新构建前端。使用 [钱包指南](integrations/wallet.zh-CN.md)。本机独立 PostgreSQL 的启动参数应明确传入 `-o "-h 127.0.0.1 -p 55432"`，避免默认端口与系统其他实例冲突。


本文对应根目录 `package.json`、`scripts/tasks.mjs` 和 `.env.example`，用于开发环境；Linux 构建、systemd、独立数据库与反代证书流程见[生产部署](deployment.md)。项目功能状态见[项目状态](project-status.md)。

## 本地开发

福利首版需要先备份本地数据库、运行 `npm run db:migrate` 升级 Goose 31，再向现有 `MODULES` 追加 `welfare`（保留 exchange 等依赖）并重启 API。入口 `/welfare`；初始规则与资格为空，管理员需明确配置。使用和回退约束见[福利指南](integrations/welfare.zh-CN.md)，本地启用不等于生产发布。

准备 Go 1.27.1、Node.js 24.15.0+、Docker Compose v2。仓库提供的数据库仅供本地开发。

```sh
npm run setup
npm run dev
```

`setup` 安装依赖并在缺失时创建 `.env`。`dev` 启动 PostgreSQL 18.6 容器、执行迁移、编译并启动 Go API 和 Vite。浏览器打开 <http://127.0.0.1:5173>。前端修改即时更新；Go 修改后重启开发命令。Ctrl+C 停止 API 和前端，数据库容器保留；使用 `docker compose -f compose.dev.yaml stop` 停止数据库。

没有 Docker 时，可使用已有 PostgreSQL：创建独立数据库，在 `.env` 中设置 `DATABASE_URL`，执行 `npm run dev:external`。当前工作机使用独立的 `.local/pgdata` PostgreSQL 16 实例（端口 55432），没有修改已有数据库。`.tools/go` 和 `.tools/sqlc` 为本机工具，均不会纳入版本管理。

本机重启独立数据库（PowerShell）：

```powershell
& 'C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe' -D "$PWD\.local\pgdata" -l "$PWD\.local\postgres.log" -o "-h 127.0.0.1 -p 55432" start
npm run dev:external
```

这个本机命令依赖已初始化的 `.local/pgdata`，不适用于全新克隆。不要同时启动占用 55432 的本地实例和 Compose 数据库。

## 本地页面失去响应诊断

诊断页面清单在 [diagnostic-pages.ts](../web/src/app/diagnostic-pages.ts)，浏览器、Worker 报告和本地接收器共用。新增路由时同步更新清单，运行 `cd web` 后执行 `npm test -- local-diagnostics` 核对模块注册表。导航点击按侧栏标识匹配，中文与英文界面记录相同的目标路径。未知页面归为 `other`，不追加搜索条件、单据编号或其他查询参数。

Vite 开发环境自动加载交互诊断；生产构建不包含该模块和 watchdog Worker。诊断不会阻止应用启动，也不自动解除点击锁、关闭弹窗或改动业务数据。热更新卸载时清理定时器、监听器和 Worker。

- 可见页面的 `body` 持续禁止点击，且没有可见弹窗/下拉超过 2 秒时，记录 `orphan_pointer_lock`。
- 独立 Worker 超过 5 秒未收到可见页面心跳时，输出 `main_thread_stall`；主线程恢复后保存记录。调试器暂停、设备休眠或浏览器调度也可能导致心跳延迟，因此它是排查证据，不等于已确定代码死循环。
- 前端异常只保存 `render_loop`、`script_error` 或 `unhandled_rejection` 分类，不保存原始错误文本、堆栈、账号、令牌、请求参数或响应内容。
- 控制台前缀为 `[GloryNavy interaction]` / `[GloryNavy interaction watchdog]`；最近 40 条异常记录保存在当前标签的 `sessionStorage` 键 `gnv:interaction-diagnostics`，刷新后会回显最近 5 条。仅保存白名单页面路径（不含查询参数）、时间、分类及阻塞时长。标签关闭后记录随会话存储结束；浏览器进程完全崩溃时不能保证保留。

F12 无法读取时，2026-09-16 新增本机诊断接收器：仅 `vite serve` 在回环地址提供 `GET/POST /__debug/interaction`，不注册到 Go、生产构建或 preview。页面/Worker 将固定的异常分类、白名单页面路径、主线程/Worker 来源、浏览器类别及每次加载随机生成的标签标识送到同源本地服务，不携带 Cookie、账号、原始 URL、错误文本或堆栈。启动及菜单点击也记录，以确认故障标签是否加载了诊断。Worker 可在主线程阻塞时独立发送，但整个渲染进程停顿、网络线程故障或调试器暂停仍可能影响记录；不能把心跳超时直接认定为应用死循环。

接收器校验回环来源、Host 和写入 Origin，拒绝跨源访问，最多读取 1 KiB 请求，丢弃额外字段，仅保留最新 80 条内存记录，重启 Vite 清空。不会发送到生产或第三方。故障复现前刷新本地页面；复现后在 PowerShell 读取：

```powershell
Invoke-RestMethod http://127.0.0.1:5173/__debug/interaction | ConvertTo-Json -Depth 4
```

先用 `ready` 的浏览器类别及随机标签标识区分原 Edge 标签与自动化测试；自动化注入的阻塞记录不可作为真实问题复现证据。

每 5 秒额外更新两条最新 `heartbeat`：主线程记录可见性、body 是否禁止点击、可见浮层数量及当前菜单中心是否命中自身；Worker 记录上次主线程心跳的间隔。每个随机标签/线程仅保留最新心跳，不逐次累积。不记录 DOM 文案、选择器内容或页面 HTML。复现后停留在故障标签约 10 秒再读取，以区分浏览器后台节流、主线程停止与输入/绘制异常。

- 白名单包含 `/welfare` 和 `/losses`。福利/损失连续切换回归位于 `web/e2e/welfare.spec.ts` 的“反复切换福利与损失页面并关闭下拉后仍可操作”；独立 Edge 无扩展夹具测试通过，不代表原用户配置中的卡死已修复。

有窗口、关闭 GPU 的独立 Edge 对照可在 `web` 目录执行以下命令（路径按本机安装位置替换），不改日常浏览器设置。Playwright 仍使用临时配置及自动化默认参数，测试数据为夹具，不能视为与用户现场完全相同。

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
$env:PLAYWRIGHT_DISABLE_GPU = '1'
npm run test:e2e -- exchange.spec.ts welfare.spec.ts --project=desktop --workers=1 --headed --grep '现场速度|反复切换福利'
Remove-Item Env:PLAYWRIGHT_DISABLE_GPU
Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE
```

2026-09-16 焦点对照未改善用户原 Edge 的卡死，已撤回该调整和专项测试，恢复原导航焦点行为。

更接近连续鼠标输入的独立测试（在 `web` 目录，先设置上述 Edge 路径及 GPU 环境变量）：

```powershell
npm run test:e2e -- exchange.spec.ts --config playwright.edge-repro.config.ts --grep '连续鼠标切换'
```

该配置关闭 trace，保留浏览器自身的 hang monitor、IPC flood protection 和三项后台节流机制，使用原生浏览器 UA。测试在舰船配置与兑换中心之间往返 30 轮，每次展开分组后重新定位链接中心，用鼠标点击并留出 100ms 间隔。末尾检查兑换表单仍可打开，并捕获脚本错误及导航 Intervention。此配置只用于桌面诊断，采用临时浏览器配置和空配装列表，无法完整复现用户原有的 Edge 环境。

若现场在编译版本仍复现，且 DevTools 在卡住前可打开：在原 Edge 的 Performance 面板开始录制，保持 CPU/网络不限速，操作菜单至卡住后约 5 秒停止并保存 profile。仅录制导航操作，文件留在 `.local/perf/`；该目录被 Git 忽略，不提交原始诊断文件。记录停止是否响应；无法停止时不要用空文件认定无异常。分析 Main 脚本、样式/布局与帧活动，原始请求 URL/业务内容不抄入项目文档。参见[微软性能录制指南](https://learn.microsoft.com/en-us/microsoft-edge/devtools/performance/)。

复现时尽量保留失去响应的标签，先读取控制台证据；不要将手动注入的点击锁或阻塞测试当作用户问题已复现。专项验证：`npm --prefix web run test:e2e -- interaction-diagnostics.spec.ts`；正常嵌套浮层的误报检查在 `skills.spec.ts` 中。

### 编译前端的本地对照

用于判断故障是否依赖开发运行环境。先保留故障诊断，再停止占用 5173 的本地 Vite 前端进程，保留 API 和数据库。在项目根目录执行：

```powershell
npm --prefix web run build
if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
npm --prefix web run preview:local
```

访问原 `http://127.0.0.1:5173`，刷新以加载编译资源。`/api` 默认代理本地 `127.0.0.1:8080`，非默认 API 地址需设置 `API_PROXY_TARGET`。同源地址与 SSO 回调保持一致。该模式无 HMR、React 开发检查和交互诊断 Worker；修改源代码后须重新构建。`/__debug/interaction` 此时不提供诊断 JSON，不能用缺少心跳认定页面停止。

恢复开发时停止 preview，再执行 `npm --prefix web run dev`；两者不能同时占用 5173。不用于正式生产托管，不执行迁移或部署。诊断专项依赖 Vite 开发接收器，须恢复 dev 后执行；普通业务夹具导航测试可用于 preview 对照。

## 端到端测试截图

在 `web/e2e` 中用 `testInfo.outputPath("文件名.png")` 生成截图路径。Playwright 按项目、用例和运行次数隔离输出，默认保存在 Git 已忽略的 `web/test-results/`。下次运行会清理对应的输出目录。需要保留某次结果时，用 `--output` 指向单独的临时目录。不要把输出目录设为文档目录。

在仓库根目录用 PowerShell 单独检查合同下拉菜单时，可以这样指定临时目录。

```powershell
$results = Join-Path $env:TEMP ("glorynavy-e2e-" + [guid]::NewGuid())
npm --prefix web run test:e2e -- contracts.spec.ts --grep "opened contract dropdowns fit" --output "$results"
```

[成员目录、出勤与建筑的可选截图](../web/e2e/member-capture.ts)仅在设置 `SEAT_CAPTURE_DIR` 时生成。指定仓库外的目录时会额外导出一份，指定仓库内的目录时只保留 Playwright 临时结果。

正式归档时，先核对画面、模拟数据和敏感信息，再手动将选定的图片复制到 [UI 审查目录](ui/reviews/)，并在对应页面文档注明日期、视口和适用版本。日常测试不得直接写入归档目录。已合并的截图可按原文件名查询[归档对照表](ui/reviews/README.md)。

## 浏览器测试的接口模拟

- 权限和角色授权用例复用 [账户模拟](../web/e2e/account-modules-fixture.ts)，包含 QQ 群选项和当前申请。各场景再登记自己的权限响应，避免账户页额外请求落到真实接口。授权测试在点击前监听回调地址，等页面加载后再核对错误提示。
- [贷款申请](../web/e2e/loan-repayment.spec.ts)和[出借](../web/e2e/loan-cancellation.spec.ts)创建成功时，模拟接口须返回正整数字符串 ID，例如 `{"data":{"id":"1"}}`。仅捕获提交参数并返回空对象会使表单保留错误提示。
- [多份兑换](../web/e2e/exchange-quantity.spec.ts)由申请人下单，另一名经办人从「全部兑换」查看该订单。先点击「开始发放」，再核对合同的整 ISK 金额和结算编号。模拟需区分两个账号的订单范围和发放状态。

- 福利审批列表和单据归属查询都使用 `/api/v1/welfare/settlements`。确认为未合批的单据返回 `{"data":{"items":[],"resolved":true}}`。已批准且允许当前经办人单发的单据还须提供 `handoff` 操作。保留归属未知、已合批和本人单据的拒绝用例。
- 开发模式可能在挂载时取消首次读取。工作台用例核对所有订单请求的个人范围，按完成的请求统计读取次数。审批刷新用例在点击刷新前切换模拟数据，避免用首个请求的序号代表业务状态。

### 桌面与手机交互回归

默认 Playwright 配置分别运行桌面和 Pixel 7 模拟项目。以下场景在两端使用不同的操作和断言。手机短屏滑动通过 Chromium 触摸事件验证，实体设备仍需单独验收。

| 场景 | 桌面检查 | 手机检查 |
| --- | --- | --- |
| [兑换连续切换](../web/e2e/exchange.spec.ts) | 鼠标点击展开后的链接中心 | 触摸菜单、分组和链接，检查每次切页及自动收起，最后打开兑换表单 |
| [导航开合](../web/e2e/sidebar-navigation.spec.ts) | 隐藏、恢复侧栏并保留焦点 | 触摸打开菜单，用空格关闭、回车重开，保留按钮焦点和当前页 |
| 短屏导航 | 滚轮独立滚动侧栏，检查强制配色下的滚动条 | 滑动页面，按 Tab 到达末尾的帮助链接，回车选页 |
| [工作台入口](../web/e2e/workspace.spec.ts) | 钱包首屏可见，栏内操作可达 | 审批员显示五条待办，普通成员不读取审批队列。两者均可滚动查看钱包并触摸末个入口 |
| 工作台多条兑换 | 笔记本按 120% 系统缩放检查首屏 | 两种身份分别在 320×568 和 667×375 下查看五条兑换记录，检查末条状态和钱包链接 |
| 工作台切换成员菜单 | 切页时侧栏与正文宽度稳定 | 展开分组、进入帮助、返回工作台，菜单自动收起且正文横向位置和宽度稳定 |

在仓库根目录运行 `npm --prefix web run test:e2e -- exchange.spec.ts sidebar-navigation.spec.ts workspace.spec.ts --workers=1 --retries=0`。仅验证手机时追加 `--project=mobile`。

### 开发服务器与 SEO 构建预览

普通交互和诊断用例使用 Vite 开发服务器（默认 `127.0.0.1:5173`）。[SEO 用例](../web/e2e/home-seo.spec.ts)为每个执行它的 Playwright 工作进程启动独立的 Vite 预览，使用回环地址和动态端口，结束时关闭。浏览器导航和 HTTP 请求都读取 `web/dist` 中的预渲染文档。无需停止开发服务器或手工切换 5173 端口。

在仓库根目录执行下列命令。首页源码、文案或抓取规则变更后须重新构建，以免测试旧页面。

```powershell
npm --prefix web run build
if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
npm --prefix web run test:e2e
```

只检查公开文档时，将最后一行替换为 `npm --prefix web run test:e2e -- home-seo.spec.ts`。预览依赖完整构建，单独启动开发服务器不会生成这些文件。

## GitNexus 索引维护

在仓库根目录按需选择以下命令。

- `npm run gitnexus:check` 只核对已有索引的新鲜度、完整性和上游评级，不触发重建。
- `npm run gitnexus:rebuild` 用于首次建索引、日常刷新和修复异常。脚本跳过解析缓存，重新解析源码，强制完整重建图和全文索引，然后自动执行上述检查。

项目文档、调用方脚本和 Git Hooks 统一使用这两个入口。只有[维护脚本](../scripts/gitnexus.mjs)直接调用分析器，不执行增量更新。此前本机 GitNexus 1.6.12 和 LadybugDB 0.18.3 增量更新后，按名称扫描曾读到空 ID，导致函数评级异常。

两条命令均独立于 `npm run check`，不启动应用或运行浏览器测试。任何一步失败都会返回非零退出码。

### 运行环境

维护脚本默认复用当前仓库 `.gitnexus/meta.json` 记录的 GitNexus 和 Node 路径。首次建立索引、迁移目录或原工具路径失效时，在当前终端指定可信的绝对路径。以下 PowerShell 示例中的目录需要替换为本机安装位置。

```powershell
$env:GITNEXUS_CLI = 'C:\Tools\node_modules\gitnexus\dist\cli\index.js'
$env:GITNEXUS_NODE = 'C:\Tools\node\node.exe'
npm run gitnexus:rebuild
```

显式指定 CLI 时，若省略 `GITNEXUS_NODE`，脚本使用当前 Node。已设置的 `GITNEXUS_MAX_FILE_SIZE` 优先，否则沿用本仓库上次索引的文件大小上限。脚本不读取应用的 `.env`，不安装或升级依赖，只加载已有的数据库扩展。此入口针对仓库根目录的 `.gitnexus` 工作区索引。

### 验收与排查

1. `npm run gitnexus:check` 会核对索引所属的工作区、Git HEAD、分析器和覆盖文件的内容。提交后若要使用新版本的索引，运行 `npm run gitnexus:rebuild`。
2. [图检查脚本](../scripts/gitnexus-graph.mjs)用同一套 GitNexus 自带的驱动只读打开 LadybugDB，按表扫描节点 ID，拒绝空值和重复值，核对文件、节点及关系总数。
3. 以 [captureDialogLayout](../web/e2e/dialog-layout.ts) 为样本查询上游，包含测试调用方。目标不匹配、结果不完整、无直接调用方或评级未知都视为失败。有效的高风险评级仍须审查。若样本改名或移除，同步更新检查脚本和测试。

检查失败时先看失败步骤。路径或运行时不匹配时核对本机工具，索引过期或出现空 ID 时执行完整重建。若重建后仍失败，保留日志并核对源码调用方，暂停依赖该评级的操作。运行 `node --test scripts/gitnexus.test.mjs` 可单独验证检查逻辑。

## 常用命令

| 命令 | 功能 |
| --- | --- |
| `npm run auth:key` | 在本机 .env 生成缺失的 EVE 令牌加密密钥 |
| `npm run access:admin -- --character ID` | 为已登录的角色对应账号设置本站管理员 |
| `npm run sde:import -- --latest` | 检查官方 Tranquility 新版本并按需导入物品中英文名称，见[SDE 运行指南](integrations/sde-names.zh-CN.md) |
| `npm run sde:import -- --status` | 查看活动 SDE、最近检查结果及下次检查时间 |
| `npm run sde:import -- --resume` | 解除手动回退后的版本固定，使下次自动检查到期 |
| `npm run db:migrate` | 依次应用 Goose 与 River 自有迁移，可重复执行 |
| `npm run db:generate` | 使用 sqlc 1.31.1 重新生成查询代码 |
| `npm run gitnexus:rebuild` | [完整重建并检查 GitNexus 索引](#gitnexus-索引维护) |
| `npm run gitnexus:check` | 只检查现有索引的新鲜度、完整性与上游查询 |
| `npm run check` | Go vet、Go 测试、前端 lint、单元测试与生产构建 |
| `go test -count=1 -v -run '^TestOpenAPIRouteParity$' ./internal/app` | 设置专用测试库 `TEST_DATABASE_URL` 后，[核对全模块路由](../internal/app/openapi_routes_test.go)与 [OpenAPI](../api/openapi.yaml) 的 HTTP 方法和路径。缺少测试库时跳过。新增模块时同步维护测试宿主的 `stageModules`。该检查不会发起业务请求，不验证权限与响应字段 |
| `npm --prefix web run test:e2e` | 桌面与手机浏览器测试（先迁移数据库并构建前端） |
| `npm run build` | 生成 `bin/server`（Windows 为 `.exe`）与 `web/dist` |

首次浏览器测试前在 `web` 目录运行 `npx playwright install chromium`。下载受限时，可设置 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 为已安装 Chrome 的绝对路径。设置 `TEST_DATABASE_URL` 后，Go 测试会在该数据库的随机独立 schema 内执行迁移、重复迁移、回滚与就绪检查，完成后删除该测试 schema；不设置时明确跳过集成测试。请指向开发/测试数据库。

如 Go 官方代理在当前网络不可达，可为当前终端设置 `GOPROXY=https://goproxy.cn,direct`，保留默认校验机制。项目不修改全局 Go 配置。

## 配置说明

配置样例见 [`.env.example`](../.env.example)，脚本读取本机 `.env`，终端中已设置的同名环境变量优先生效。修改 Go 代码或启动配置后重启开发命令。

| 配置 | 当前行为 |
| --- | --- |
| `DATABASE_URL` | 必填，连接独立开发数据库；示例账号仅供本地使用 |
| `HTTP_ADDR` | API 默认 `127.0.0.1:8080` |
| `PUBLIC_ORIGIN` | 默认 `http://127.0.0.1:5173`，不带路径或尾斜杠；本地回环允许 HTTP，其他环境要求 HTTPS |
| `EVE_ENVIRONMENT` | 当前仅支持 `tranquility` |
| `MODULES` | 默认 `system,identity,eve,access,community,attendance,sentry`；system 必需，依赖必须完整 |
| `EVE_CLIENT_ID` / `EVE_CLIENT_SECRET` | 两项都为空时登录不可用；启用时必须成对提供，仅在后端使用 |
| `EVE_TOKEN_KEY` | 启用 eve 且配置 EVE 登录时需要 Base64 编码的 32 字节密钥；只在缺失时生成，升级时保留 |
| `ESI_USER_AGENT` | 默认 GloryNavy/0.1.0；部署前建议补充真实运维联系方式，只接受最多 256 个可打印 ASCII 字符 |
| `DB_MAX_CONNS` | 默认 10，配置范围 1–100；默认值不是容量验收结论 |
| `APPROVAL_DUAL_READ` | 默认 `false`；审批索引启用期间可设为 `true`，在后台将统一索引结果与旧来源聚合按相同筛选、权限和游标比对，只记录差异，不改变响应；完成 P2 验收后应关闭 |
| `MEMBER_PREVIEW_ALL` | 默认 `false`。设为 `true` 后，所有有效登录账号可试用新版。无论是否开启，业务权限不变 |
| `MEMBER_PREVIEW_ACCOUNTS` | 可选。逗号分隔的本站账号 UUID。未启用全员开关时，留空关闭新版试用。配合含 `--member-preview` 的发布包使用，不改变业务权限。非法 ID 会阻止启动 |
| `APPROVAL_INDEX_ACCOUNTS` | 可选的逗号分隔本站账号 UUID 白名单；非空时只有名单账号走审批索引，其他账号继续旧来源聚合，用于 P3 灰度。留空保持当前全量索引路径；不改变详情和审批写入的来源鉴权 |
| `LOG_LEVEL` | 默认 `info`，由 Go slog 校验 |
| `API_PROXY_TARGET` | Vite 代理目标；开发脚本在未指定时按 `HTTP_ADDR` 生成 |
| `TEST_DATABASE_URL` | Go 数据库集成测试使用的独立开发/测试库 |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE` | 浏览器测试使用已安装 Chrome 时提供绝对路径 |
| `SENTRY_INTEGRATION_URL` / `SENTRY_INTEGRATION_TOKEN` | 可选的后端到 EVE Sentry 密钥投影地址与服务凭据；必须成对配置，HTTPS origin（本地回环可用 HTTP），Token 至少 32 字符；不下发前端 |
| `SENTRY_ALERT_CONSUMPTION_ENABLED` | 兼容配置校验，默认为 `false`；实际收费开关持久化在 `sentry_alert_pricing.charging_enabled`，由管理员在 `/sentry` 前端配置；要求 `MODULES` 同时包含 `sentry`、`exchange`、`eve` 才具备收费能力 |
| `SENTRY_ALERT_PRICE_VERSION` | 启用预警收费时必填的冻结费率版本；无默认值 |
| `SENTRY_ALERT_UNIT_SECONDS` / `SENTRY_ALERT_UNIT_PRICE_MINOR` | 启用预警收费时必填的时间单位秒数与每单位果壳币最小单位价格；无默认值 |
| `SENTRY_ALERT_MAX_GRANT_SECONDS` / `SENTRY_ALERT_GRANT_TTL` | 启用预警收费时必填的单次授权上限与授权有效期；无默认值 |
| `QQ_BOT_APP_ID` / `QQ_BOT_APP_SECRET` / `QQ_BOT_API_BASE` | 官方 QQ Bot 的迁移兜底配置；管理员首次保存官方配置后由数据库设置接管，Secret 只写入并加密保存 |
| `QQ_BOT_GROUP_OPENIDS` | 官方 QQ Bot 自动审批的群 OpenID，逗号分隔；必须是 bot-scoped Group OpenID，不能填数字群号；管理员首次保存前的兜底列表 |

客户端密钥、加密密钥和 EVE 令牌不得放入 `VITE_*` 配置。命令、截图和文档中不要打印真实 `.env`。

## EVE 登录与本地入口

- 页面：[登录](http://127.0.0.1:5173/login)、[我的角色](http://127.0.0.1:5173/account)、[系统状态](http://127.0.0.1:5173/system)。
- EVE 开发者应用回调：`http://127.0.0.1:5173/api/v1/eve/callback`。使用 `127.0.0.1` 登录，不与 `localhost` 混用。
- 按[登录配置](integrations/eve-login.zh-CN.md)及[SeAT 默认 scopes](integrations/seat-login-scopes.zh-CN.md)配置现有应用，保留已有凭据和令牌密钥。
- 初次授予本站管理员：对已登录过的角色执行 `npm run access:admin -- --character ID`；撤销使用 `npm run access:admin -- --character ID --revoke`。这是明确的运维操作，不自动把第一个用户或游戏 Director 升为本站管理员。

## 迁移与构建边界

当前 QQ 机器人按用户要求接入 NapCatQQ / OneBot 11：Goose 91、独立运行服务、数字 QQ 验证和 `/community` 管理，详见[中文指南](integrations/qq-onebot.zh-CN.md)。旧官方环境变量仅用于尚未保存 OneBot 配置的兼容模式，不用于 NapCat。以下官方启动步骤保留为历史兼容说明。

社区资料模块默认启用；旧的显式 `MODULES` 配置需追加 `community`。迁移 `00008` 建立资料与确认历史表，`00050`/`00051` 增加机器人事件与官方 QQ 一次性绑定码，`00052` 增加入群申请与群范围绑定，`00053`/`00054` 增加管理员群与 Bot 配置；旧用户首次访问角色页补填两项资料。需要官方 QQ 机器人时，可暂时在服务端环境配置 `QQ_BOT_APP_ID`、`QQ_BOT_APP_SECRET`、`QQ_BOT_API_BASE` 和可选的 `QQ_BOT_GROUP_OPENIDS` 作为首次迁移兜底，并把 `PUBLIC_ORIGIN/api/v1/community/qq/official/webhook` 配置到 QQ 开放平台；旧版管理员页面曾在 `/account` 维护 AppID、API 地址、密钥和群配置，保存后数据库设置优先。App Secret 只在写入时从前端提交，后端使用由 `EVE_TOKEN_KEY` 派生的密钥加密，页面和接口不会回显。不要把 Bot Secret 放到日志或聊天中。

`dev` 和 `dev:external` 在 API 启动前执行迁移。`npm run start:api` 只编译和运行 API，不执行迁移，也不启动 Vite；单独启动前先运行 `npm run db:migrate`。`npm run build` 只生成构建产物，不执行部署或数据库迁移。

新增查询后执行 `npm run db:generate` 并核对生成结果。模块查询保存在各自的 `internal/store`，不手改生成文件。废弃的认证/考勤 SQL 草稿已清理；只使用 `migrations/` 与模块私有查询，不从历史文档恢复草稿执行。

当前 Goose 最高版本为 `00121`，仓库中共有 120 份业务迁移，`00064` 后接 `00066`。核查时将已应用的版本逐一与 `migrations/` 下的 SQL 文件比对，并单独检查 River 迁移。foundation marker 为 1，用来标记模块兼容性。API 不会在启动时自动修复缺失结构。更多约定见[模块开发](module-development.md)。

`00007` 自动将已有单角色用户的角色设为主角色；若非标准数据中已存在一名用户多个角色，则中止迁移，需先备份并制定明确回填方案，不可通过删除角色绕过。升级保留现有凭据与 `EVE_TOKEN_KEY`。操作入口及限制见[多角色说明](integrations/seat-multi-character.zh-CN.md)。

## 排查入口

| 现象 | 检查方式 |
| --- | --- |
| API 无法启动 | 检查配置名、数据库连接和模块依赖；先看当前终端的错误摘要，不输出密钥 |
| 就绪检查 503 | 检查开发库是否启动、迁移是否完成；`/health/live` 存活不代表数据库就绪 |
| 前端 API 访问失败 | 检查 API 监听地址、Vite 同源代理目标和服务是否在运行 |
| 登录提示未配置 | 检查后端凭据是否成对设置，access 启用时是否设置加密密钥，然后重启 |
| 授权失败或反复要求更新 | 按登录指南核对 origin、回调、应用 scopes 和玩家授权范围 |
| Go 数据库测试显示跳过 | 设置开发用 `TEST_DATABASE_URL` 后再运行对应测试，跳过不能写成集成测试通过 |
| 浏览器测试无法启动 | 安装 Playwright Chromium 或设置已安装 Chrome 的路径，先执行数据库迁移 |

配置错误、缺失 scope 与真实 EVE 服务故障需要分别定位，不通过关闭校验或直接修改身份表绕过。安全地保留请求 ID 以关联日志。

功能变更后的文档更新范围见[贡献与文档维护](../CONTRIBUTING.md)。

## 权限管理升级

执行 `npm run db:migrate` 至 `00009_access_management.sql` 后重启开发服务。页面 `/access` 仅对管理员或具备 `access.manage` 的账号开放。首位管理员先完成 EVE 登录，再执行 `npm run access:admin -- --character 角色ID`；不自动提权首个登录用户。管理 PUT 角色请求新增必填 `version`，DELETE 角色请求新增 `version` 查询参数，旧调用方须同步更新；详见[权限说明](integrations/seat-authorization.zh-CN.md)。

## ESI 同步升级（2026-09-14）

停止旧 API 后备份数据库及令牌密钥，执行 `npm run db:migrate` 应用 Goose 10 和 River 自有迁移，再启动 API。勿同时运行旧轮询器和 River。`/account` 提供本人角色状态，`/sync` 要求 `eve.sync.manage`；队列未就绪不会接受刷新。配置、保留策略与恢复见[中英文运行指南](integrations/esi-sync.zh-CN.md)。

## 合同同步升级

停止旧 API 并备份数据库后，`npm run db:migrate` 应用 Goose 15，再启动匹配的新 worker。首次合同目标立即到期，沿用共享限流、缓存与加密密钥；角色已授权清单缺少合同 scopes 时更新 EVE 授权。新增队列并发为 1，总数据 worker 并发为 3，资源参数仍需生产压测。见[合同运行说明](integrations/contracts.zh-CN.md)。

## SDE 自动更新

`SDE_AUTO_UPDATE=true`、`SDE_CHECK_INTERVAL=6h`、`SDE_WORK_DIR=.local/sde` 为默认配置。应用启用 eve 模块后，公共 SDE 任务在独立 `eve_sde` 队列运行，即使尚未配置 SSO。迁移 15 后须启动匹配的新 worker；旧版本不要消费新增的 `eve.sde-update.v1`。升级前停止旧 API 并备份，执行 `npm run db:migrate` 后重启。自动检查不需要添加 Codex 自动化或系统 cron；配置范围、失败恢复和版本固定见[SDE 中英文指南](integrations/sde-names.zh-CN.md)。

## ESI 客户端升级（2026-09-15）

当前 Goose 最新为 `00020_esi_sliding_budget.sql`。停止旧 API/worker、备份数据库与加密配置，执行 `npm run db:migrate` 后启动匹配代码；保留旧预算债务，不手动清空限流表。官方目录在根目录用 `node scripts/update-esi-catalog.mjs` 更新，固定客户端兼容日期，审查生成差异后测试构建。升级与回退详见[中英文客户端指南](integrations/esi-client.zh-CN.md)。

## 考勤模块升级

当前考勤/PAP 为 Goose 24，独立果壳币 exchange 模块使用 Goose 26，需在 MODULES 启用 exchange；手动/自动兑换和配置步骤见[兑换指南](integrations/exchange.zh-CN.md)，星系名称需 Goose 23 与 SDE mapper 2。迁移后运行 `npm run sde:import -- --latest` 导入名称，参见 [SDE 指南](integrations/sde-names.zh-CN.md)。停止本地 API 并备份开发库后运行 `npm run db:migrate`，保留原密钥及模块配置，再运行 `npm run dev:external`。新点名才生成舰船快照，旧装配不回填；成员详情“舰船与损失”提供状态与损失重试。新增任务及回退见[考勤指南](integrations/attendance.zh-CN.md)。

现有 `.env` 不会随默认值自动改写；启用考勤需在原 `MODULES` 追加 `attendance`，保留 identity/eve/access 依赖，运行 `npm run db:migrate` 后重启同版前后端。本期 Goose 21 不执行旧草稿 SQL。无 EVE 配置仍可读取已有考勤和统计，但不能抓取舰队/采集新在线状态。回退旧二进制前必须阻塞 online 目标，见[指南](integrations/attendance.zh-CN.md)。

## 舰船配置本地开发（Goose 27）

在既有 MODULES 中加入 fittings；先备份，运行 `npm run db:migrate`、`npm --prefix web ci`，重启本地服务后访问 `/fittings`。前端回归 `npm --prefix web run test`，构建 `npm --prefix web run build`；数据库验证设置仅指向隔离测试环境的 TEST_DATABASE_URL 后运行 `go test ./internal/modules/fittings ./internal/modules/eve ./internal/app`。npm ci 会安装锁定的 WASM/SDE 包。升级/禁用/旧二进制回退见[配装中英文指南](integrations/fittings.zh-CN.md)。

## 本地技能管理

保留 MODULES 原值并追加 `skills`，备份后运行 `npm run db:migrate` 和 `npm run build`，重启本地 API；前端 `/skills` 自动按模块声明显示。新迁移为 Goose 28，不改生产环境。官方目录重建和功能边界见[技能指南](integrations/skills.zh-CN.md)。

### 配装库本地升级

备份后运行 `npm run db:migrate` 应用 Goose 29 和 River；fittings 保留在 MODULES，技能生成入口需 skills。启用 fittings 会在基线 scope 上追加 esi-fittings.write_fittings.v1；开发者应用需启用，旧角色重新授权后才可保存到游戏。当前页面不再提供属性模拟，见[运行指南](integrations/fittings.zh-CN.md)。
## 账号合并本地升级（首次 Goose 30）

“我的角色”增加合并账号流程。先停止 API/worker 并备份数据库与 `.env`，执行 `npm run db:migrate` 维护 Goose 30 和 River，再启动同版前后端。没有新增 scopes 或 MODULES；真实账号不自动合并。已产生合并记录时 Down 会拒绝删除原归属追溯；使用兼容 schema 回退。使用与验证范围见[账号合并指南](integrations/account-merge.zh-CN.md)。

## 全站布局与浏览器回归

本机安装 Chrome 和 Edge、启动本地 API 与 5173 前端后，在仓库根目录运行：

```powershell
npm --prefix web run build
npm --prefix web run test:e2e -- --config playwright.layout.config.ts --workers=3
```

`playwright.layout.config.ts` 使用 Chrome/Edge 独立测试会话，各有桌面与 Pixel 7 模拟视口。页面状态检查另覆盖中英文、1440/375/320px；不等同于真实 Android/iOS 设备。若复用的是 Vite preview，须先构建前端。业务写入测试由接口夹具拦截，不使用用户的浏览器登录状态。

结果默认写到 `.local/layout-regression/results.json`，截图与失败 trace 在其 `results/` 子目录。可用 `LAYOUT_RESULT_DIR`、`LAYOUT_REPORT_FILE` 指定复测输出位置，以保留首次证据。状态与权限夹具只证明前端行为，不代替生产权限验收或 ESI 真实联调。

该配置排除 `interaction-diagnostics.spec.ts`：它验证仅在开发构建启用的诊断 worker，应另用 Vite dev 与默认测试配置运行。发布构建仍运行菜单切换和弹窗关闭后的可操作性测试；不据此宣称已修复用户原 Edge 配置中的卡顿。覆盖范围见[排版检查记录](ui/layout-review-2026-09-20.md)。

数据库慢查询观测：DB_SLOW_QUERY_MS 默认 500 毫秒（0 关闭），仅记录安全标识与耗时。Goose 46 并发建立历史保留期索引，详细边界与复测方法见[数据库性能](database-performance.md)。

## 本地军团介绍首页（2026-09-23）

原开发服务启动后访问 `http://127.0.0.1:5173/` 查看公开介绍；成员工作台位于 `/workspace`，独立登录页仍是 `/login`。前端 `npm ci` 安装锁定的 GSAP 依赖，无新增环境变量、scope 或数据库迁移。首页只依赖会话查询决定入口，后端不可用时介绍仍可阅读。见 [页面说明](ui/homepage.md)。
