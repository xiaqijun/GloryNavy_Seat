# 项目协作规则

在安全、权限和项目硬约束内，用户当前指令优先于 Skill。按任务查阅下列资料，在授权范围内完成并验证，说明未验证项。保护凭证，删除、付款、发送消息、对外发布和其他不可逆操作须有明确的对象与范围授权。

## 已确认方向

- 自研 EVE 军团管理平台；后端 Go，前端 React，默认中文、支持中英文切换，生产服务器 4C4G。
- 游戏接入环境已确认为国际服 Tranquility，按该环境的官方 SSO、ESI 和 SDE 实现。
- 技术基线及待确认事项见 `docs/tech-stack.md`，不要把其中的建议版本或容量参数当作已验证结论。
- 硬件配置用于部署预算和压测，不反复以 4C4G 作为架构与功能选择的约束。

## 模块与认证边界

- 新增业务前读取 `docs/architecture.md` 与 `docs/module-development.md`。Go 模块使用 `internal/modules/<id>`，通过宿主注册；前端页面与导航使用统一模块声明。
- SQL 和生成代码归模块私有 `internal/store`；跨模块经注入的业务服务接口协作，不直接导入其他模块 store。
- 接口默认受保护，由宿主强制鉴权；access 实施 SeAT 风格军团策略和本站 RBAC，未知能力拒绝。业务端点还必须检查目标对象，参考 access 的军团概览接口；不能只依赖 access.self。前端可见性不代替权限。
- 权限目录仅开放已完成的对应业务能力。新增功能时同步登记 `ManageableCatalog` 和页面入口；未开发的军团业务、钱包或分部能力不得提前放入配置页面。底层历史权限兼容不等于开放前端配置。
- 已交付权限目录包含 `access.manage` 与独立的 `eve.sync.manage`；同步元数据管理不代表拥有所有游戏业务数据访问权。
- 站点管理员可以查看其他成员已交付的业务数据；每次请求核对当前管理员标志，access.manage、eve.sync.manage 和游戏职务不能替代。未知能力仍拒绝。
- `/members` 和管理员专用 access.members.read 已实现。新增数据模块继续支持管理员读取，并检查对象存在、有效绑定和数据范围；不扩大绑号、解绑、重新授权、资料修改等写操作。个人合同允许本人或管理员读取有效绑定角色，异常或解绑角色拒绝。当前说明见 docs/ui/members.md 和中英文授权文档。
- 登录、主角色和查看角色分离。普通登录不隐式绑号，同名或相同社区资料不触发合并。手填 QQ/KOOK 资料不证明身份，修改即失效旧确认。正式数据库结构以 `migrations/` 和模块私有 store 为准。
- 登录和重新授权按 [SSO 指南](docs/integrations/seat-login-scopes.zh-CN.md) 与 [完整权限清单](docs/integrations/eve-all-scopes.txt) 核对，新增权限须本人重新授权。保留独立的 `/login`、`/account` 和[军团授权策略](docs/integrations/seat-authorization.zh-CN.md)。

## 按任务定位业务规则

改动相关模块、迁移数据或回退版本时，查阅[业务兼容与回退边界](docs/agent-compatibility.md)中的对应章节和模块指南。跨模块取涉及章节的并集。保留历史数据、审计、幂等约束和各迁移的回退限制。

- [身份与消息](docs/agent-compatibility.md#identity) 账号合并需独立 SSO 与显式确认。官方 QQ Bot 使用 WebSocket，旧身份隔离。提醒结果不确定时不自动重试。
- [同步与证据](docs/agent-compatibility.md#sync) ESI / SDE 维护授权代次、租约和版本隔离。后台载荷不带令牌，网络抓取放在业务发布事务外。`npm run db:migrate` 同步维护 Goose 与 River。
- [审批与反馈](docs/agent-compatibility.md#review) 审批中心只读聚合，来源 API 复核权限。禁止自审、自交付和审核自己的取消。反馈撤销保留证据与奖励。
- [结算编号](docs/agent-compatibility.md#settlement) 新单用类型、UTC 日期和至少六位十进制流水号，历史编号与别名严格匹配。迁移不自动换号。
- [福利与交付](docs/agent-compatibility.md#welfare) 管理员在游戏内创建发放合同，本站自动关联并核验。冻结证据和金额，交付合同占用永久保留。
- [出勤与兑换](docs/agent-compatibility.md#attendance) 支持进行中点名发分和活动结束后发分，同场同角色不重复，后来入队可补发。定时同步与自动兑币分开配置。

## UI 设计与 Skill 协作

- 开始界面设计、实现或审查前，读取 `docs/ui-design-rules.md`。
- 卡片与列表按信息量和实际可用宽度选择列数；不要靠收窄整个主列表处理留白。遵循该文档的“卡片与列表布局”，同时检查页面整体与卡片内部；具体列数和断点留在 `docs/ui/` 页面说明，不一律套用两列。
- 固定前端文案使用 `lib/i18n.ts` 的 `msg`，同步维护英文词表，日期格式使用 `getLocale()`；原始业务内容和 API/权限/ESI 枚举值不翻译。语言切换行为与新增模块约定见 `docs/ui/language.md`。
- 用户选定的 macOS 27 设计语言是全站视觉基准。公开首页、登录入口及工作台使用同一主题、系统字体和动效体系，具体适配见 `docs/ui-design-rules.md`。
- 通用规范与页面需求、设计记录分开：登录页另读 `docs/ui/login.md`，其装饰强度、构图和文案规则不扩展为全站限制。精简文字与品牌装饰分别处理，不因“少文字”清空装饰，也不因“单调”擅自更换风格。
- ui-ux-pro-max 用于补充响应式、可访问性、交互状态和性能要求。其搜索推荐不得重新决定本项目的风格、配色、圆角或动效体系。
- 按各 Skill 的适用范围使用它们，不因涉及 UI 就自动启动 Product Design 的完整方案探索流程。
- 项目适配写入本仓库，不修改本机全局 Skill。用户后续明确调整设计时，同步维护对应文档：可复用原则更新通用规范，具体排法与参数更新页面记录。

## 文档同步（用户明确要求）

- 当前能力维护在 `docs/project-status.md`，待做事项及验收条件集中到 `docs/backlog.md`，历史交付证据归 `docs/history/`；不将旧阶段“未发布”当成现状。文档清理保留来源、许可和发布/恢复证据。
- 功能新增、修改、移除和影响使用的修复，必须在同一次交付中更新相关文档，不等待用户再次提醒。维护映射见 `CONTRIBUTING.md`。
- 文档总入口为 `docs/README.md`；行为变更记录到 `CHANGELOG.md` 的未发布部分，不虚构正式发布。
- API、配置、迁移、权限、模块边界和 UI 变化分别同步对应契约与说明；EVE 接入说明已有中英文时同步两版。页面适配不扩大为全局规则。
- 区分已实现、已验证、待真实联调和后续计划。阶段文档保留当时记录，过期步骤链接到当前指南；不要把历史测试当作本轮验证。
- 文档只写占位符或明确的本地开发示例，不写真实密钥、令牌或生产连接串。交付前检查受影响文档的命令、配置名和相对链接。
- 公开运维元数据已按 SEC-01 在线复核；真实合同交付、配装写入、成员在线统计页面和完整首页动效验收分别按待办记录，不把历史模拟测试当成真实验证。

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

Bind GitNexus to this checkout of **GloryNavy_Seat** by path using `list_repos`. Disambiguate same-name indexes before relying on results. Keep project instructions intact.

For this checkout, use the [project skills](.claude/skills/gitnexus/gitnexus-guide/SKILL.md#skills) for GitNexus commands and queries, including during reviews. If a global skill or tool hint conflicts, follow the project instructions below.

## Index maintenance

Use only the following commands from the repository root, even when a CLI or skill suggests otherwise. Do not invoke the analyzer directly or use incremental updates. Past incremental updates left node IDs empty and made impact ratings unreliable.

- Use `npm run gitnexus:check` to verify the existing index against this checkout and HEAD, check graph integrity and test an upstream impact query. This command does not rebuild the index.
- Use `npm run gitnexus:rebuild` for every authorized index refresh, including initial setup and recovery. It forces a full index-only rebuild without the parse cache and runs the same checks automatically.
- During an authorized rebuild, let GitNexus update only this checkout's entry in the global registry. Use the normal registry location. Preserve other entries, global skills, installed tools and dependencies, and MCP configuration.
- [Verify registration](.claude/skills/gitnexus/gitnexus-cli/SKILL.md#global-registration) after rebuilding. Match the checkout by absolute path in `list_repos({})`. Confirm that `lastCommit` in both the listing and `.gitnexus/meta.json` matches HEAD.
- If verification fails, report the failure and do not rely on the affected ratings until verification passes. See [GitNexus maintenance](docs/development.md#gitnexus-索引维护) for setup and troubleshooting.

## Code analysis

For every repository-scoped MCP call, pass `repo: root, branch: indexedBranch`. Use the absolute checkout path matched by `list_repos({})` as `root` and the verified `branch` in `.gitnexus/meta.json` as `indexedBranch`. [Verify the workspace index](.claude/skills/gitnexus/gitnexus-guide/SKILL.md#select-the-workspace-index) before relying on results. Pause dependent checks if the branch is missing or the snapshot cannot be verified.

- Explore unfamiliar code with `query({repo: root, branch: indexedBranch, search_query: "concept"})`. Use `context({repo: root, branch: indexedBranch, name: "symbolName"})` for callers, callees and execution flows. For Cypher, pass `statement` and bind values with `params` as shown in the [local caller query](.claude/skills/gitnexus/gitnexus-debugging/SKILL.md#trace-callers-with-cypher).
- Before editing any symbol (including a function, class or method), run `impact({repo: root, branch: indexedBranch, target: "symbolName", direction: "upstream"})`. Report direct callers, affected processes and the returned `risk` to the user before editing.
- Rename symbols with `rename({repo: root, branch: indexedBranch, symbol_name: "oldName", new_name: "newName", dry_run: true})`. Review the preview before applying authorized changes with `dry_run: false`. Avoid textual find-and-replace for symbol renames.
- Before committing, stage the intended changes, inspect `git diff --cached` and run `detect_changes({repo: root, branch: indexedBranch, scope: "staged"})`. Verify the files, symbols and flows against that diff and report `summary.risk_level`. Repeat both checks after any change to the staging area. The default scope only checks unstaged changes.
- For a regression review against main, set the Git baseline independently of the index branch with `detect_changes({repo: root, branch: indexedBranch, scope: "compare", base_ref: "main"})`.
- Use each tool's returned rating. Never infer it from counts. Explicitly warn the user about HIGH or CRITICAL findings before proceeding. Flag partial or truncated results and check missing coverage against source. If a required check cannot run against the correct snapshot, report the gap and pause only the affected action. Unknown impact cannot be treated as low risk.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/GloryNavy_Seat/context` | Codebase overview and registry status |
| `gitnexus://repo/GloryNavy_Seat/clusters` | All functional areas |
| `gitnexus://repo/GloryNavy_Seat/processes` | All execution flows |
| `gitnexus://repo/GloryNavy_Seat/process/{name}` | Step-by-step execution trace |

## Project skills

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Upstream impact, staged changes and regression reviews | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index checks, full rebuilds, cleanup and wiki generation | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
