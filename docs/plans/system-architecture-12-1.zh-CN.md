# 12.1 全系统架构审查

2026-12-25 · 审查基线为 `main` 的 `faff2ba` 加当时的工作区，包含尚未发布的 [11.3 申请中心](../ui/application-center.md)。本文记录代码、隔离验证与部署模板，未核查线上开关、真实单据或服务器。

> **修复后复核（本地，未发布）**　下文的问题、行号和统计保留审查时的基线。P1 四项均已修复。P2 已处理审批索引启动与并发、可选模块误启动、接口清单差异、兑换重复请求和借贷错误分类。后续工作见[整改待办](../backlog.md#architecture-122)。
>
> 专项测试通过后，在隔离 PostgreSQL 执行全量 Go 测试，按顶层计 779 项通过、0 失败、5 项跳过。跳过成员浏览器、成员联调站、官方 QQ 实连、超大同步历史执行计划及公开战报实连。`go vet` 通过，测试库已停。[路由回归测试](../../internal/app/openapi_routes_test.go)核对 20 个模块的 258 个操作、215 条路径，HTTP 方法和路径与 OpenAPI 完全匹配。未逐接口验证请求和响应内容。
>
> 前端 81 个测试文件共 334 项通过。TypeScript、成员与官网构建通过，静态检查在本轮未修改的文件中有 17 条警告。[发布脚本](../../deploy/test_activate_release.py)的 4 组模拟测试通过。真实 Linux 停服恢复、游戏合同和生产任务消费尚未验收。

## 决策摘要

**保留模块化单体、一个 PostgreSQL 事务边界和现有前端入口。先修审批分类、旧结算和队列生命周期，再按业务拆小宿主装配。** 当前没有吞吐、部署频率或团队独立交付方面的实测证据支持全系统拆服务。

- 用户统一从申请中心发起，经办人统一在审批中心查看。福利、兑换、贷款各自负责状态转换、对象权限和审计。两端共享来源定义，分别计算“我的申请”和“我能处理”，两种权限不可互用。
- 审批列表已有索引，可减少跨模块查询。当前最直接的问题是同一单据在来源查询和索引中出现两种分类。把写操作搬进审批中心会增加第二套业务状态。
- PAP、反馈奖励和合并交付有跨模块原子提交要求。先保留同库事务，明确事务入口、重试规则和对账手段。外部请求与事务分开。
- HTTP 可用、异步任务在运行、业务数据新鲜是三件事。发布、监控和恢复必须分别核对。

## 系统边界

```mermaid
flowchart TB
  browser["访客、成员、经办人"] --> edge["HTTPS 网关"]
  edge --> pages["公开页面 / 成员入口 / 新版成员区"]
  pages -->|"同源 API"| edge
  edge -->|"API 上游"| host["Go 宿主 · chi 路由与模块注册"]
  host --> auth["会话、资料门禁、权限与对象范围"]
  auth --> domain["业务模块及宿主注入的协作接口"]
  host -->|"公开白名单"| public["健康、登录和公开资料"]
  host --> bg["同进程后台任务"]
  bg --> river["River 队列"]
  bg --> other["审批重建 / QQ 连接与入群 / 昵称同步"]
  domain --> db[("PostgreSQL · 模块私有表 / 账本 / 索引 / 队列")]
  river --> db
  other --> db
  domain --> ext["EVE / WinterCo / 预警平台 / 物流 / 战报 / 消息渠道"]
  river --> ext
  other --> ext
```

图中箭头表示调用或数据访问，外部系统按用途合并。[宿主入口](../../cmd/server/main.go)、[HTTP 入口](../../internal/httpapi/router.go)、[模块注册](../../internal/module/registry.go)、[装配与后台启动](../../internal/app/app.go)共同决定运行边界。官网与成员区共享网关，静态资源正常不能证明 API 或队列可用。数据库迁移、作业表迁移、SDE 导入和历史清理另有[命令入口](../../cmd/)。

## 模块依赖清单

从 `go list` 获取 55 个 `internal/...` 和 `cmd/...` 包。按模块合并后，20 个模块有 47 条启动依赖、16 条直接跨模块导入。两种关系分别统计。未发现跨模块导入其他模块的私有 store。该检查不覆盖 SQL 字符串、回调和共享表中的逻辑依赖。

- 启动依赖来自各自的 `Manifest.Requires`，指启用和版本校验。直接导入只计非测试 Go 包，从使用方指向提供方。
- 最后一列记录业务职责和主要协作。例子是 `loan` 无直接跨模块导入，实际仍需多项数据。启用名单、功能可用性和对外接口注册不能互相替代。

| 模块与入口 | 启动依赖 | 直接导入 | 职责及主要协作 |
|---|---|---|---|
| [system](../../internal/modules/system/module.go) | — | — | 状态和平台元数据校验，作为宿主必选模块 |
| [identity](../../internal/modules/identity/module.go) | — | — | 登录、角色绑定、合并。通过宿主协调账号锁、清理和合并参与方 |
| [eve](../../internal/modules/eve/handler.go) | identity | identity | 对接 Tranquility 的 SSO、ESI、SDE，管理授权代次、合同和数据快照。当前还启动通用任务队列 |
| [access](../../internal/modules/access/module.go) | identity、eve | — | 角色、能力和军团范围。宿主提供有效角色、军团事实、访问成员数据及权限变更通知 |
| [community](../../internal/modules/community/module.go) | identity | eve、structures | 账号社区资料、官方 QQ 连接、入群和建筑群提醒。依赖有效身份、管理员检查与可见建筑 |
| [structures](../../internal/modules/structures/module.go) | identity、eve、access | eve | 按军团读取建筑及服务状态，为建筑管理和通知提供对象范围内的资料 |
| [wallet](../../internal/modules/wallet/http.go) | identity、eve、access | eve | 按主体读取钱包和统计。宿主提供身份绑定、授权、名称和静态数据 |
| [fittings](../../internal/modules/fittings/http.go) | identity、eve、access | eve | 个人和军团配装库，授权后写入游戏。为兑换和福利提供配装信息 |
| [skills](../../internal/modules/skills/http.go) | identity、eve、access | eve | 技能现状和军团要求。以有效角色、技能快照和授权范围为界 |
| [market](../../internal/modules/market/http.go) | identity、eve、access | eve | 物品与合同估价，依赖类型解析、合同读取和 Jita 行情。为福利、兑换等提供估价 |
| [lp](../../internal/modules/lp/http.go) | identity、access、eve | eve | LP 查询，宿主注入 ESI 请求能力。查询与本站奖励兑换分开 |
| [courier](../../internal/modules/courier/http.go) | identity、access | — | 快递路线与估价，调用外部服务。报价超时由宿主单独处理 |
| [attendance](../../internal/modules/attendance/http.go) | identity、eve、access | eve | 军团活动、舰队、点名和 PAP。接入联盟采集、果壳币账本和多渠道通知 |
| [exchange](../../internal/modules/exchange/http.go) | identity、eve、access | eve、fittings、market | 果壳币账本、奖励订单和交付。对接身份锁、配装、估价、合同及多个入账来源 |
| [welfare](../../internal/modules/welfare/http.go) | identity、eve、access、exchange | eve、fittings、market | 福利、补损、旗舰补贴及批次结算。复核游戏证据，调用兑换的事务接口合并交付 |
| [loan](../../internal/modules/loan/http.go) | identity、eve、access | — | 授信、借贷、担保、抵押及还款。宿主注入出勤、收入、资产估价、操作权限和合同证据 |
| [sentry](../../internal/modules/sentry/http.go) | identity、access | — | 外部预警平台对接、用量结算和监控奖励。资金经宿主接入果壳币账本 |
| [feedback](../../internal/modules/feedback/http.go) | identity、access | — | 反馈、截图、处理和采纳奖励。奖励通过同一事务记账 |
| [approval](../../internal/modules/approval/http.go) | identity、access | — | 聚合福利、兑换、军团贷款的列表与经办权限。业务单和写入规则归各来源 |
| [reminder](../../internal/modules/reminder/handler.go) | identity、access、eve、approval | — | 收集业务提醒，生成游戏邮件和普通邮件并记录结果。QQ 建筑推送另由 community 负责 |

### 宿主注入的主要关系

```mermaid
flowchart LR
  user["申请中心 · 本人"] --> w["福利"]
  user --> e["兑换 / 果壳币"]
  user --> l["贷款"]
  review["审批中心 · 经办人"] -->|"列表"| ix["审批索引"]
  w -->|"快照"| ix
  e -->|"快照 / 单条刷新"| ix
  l -->|"快照"| ix
  review -->|"来源授权、详情与操作"| src["各业务来源 API"]
  w -->|"合并发放事务"| e
  f["出勤 / 反馈 / 预警"] -->|"入账或扣款"| e
  l --> ev["EVE 证据与合同"]
  w --> ev
  e --> ev
  l --> evidence["收入 / PAP / 资产估价"]
  rem["邮件提醒"] -->|"筛选并复核待办"| review
  rem -->|"结果与到期"| src
```

图中“来源 API”表示已有业务接口。邮件提醒在服务端调用审批服务，不经过浏览器。用户在审批界面执行命令时仍由来源模块写入。申请中心覆盖 9 类发起场景，其中 7 类需审批、2 类免审批，详见[流程盘点](application-flows-11-1.zh-CN.md)。反馈、入群有各自的生命周期。

## 数据库与账号边界

使用仓库[迁移](../../migrations/)和[独立测试 schema](../../internal/testutil/database.go)，查询 `pg_class`、`pg_index` 和 `pg_constraint`。本工作区有 119 个 SQL 迁移文件，最高文件序号 00120。迁移后的测试 schema 有 **168 张普通表、343 个索引、143 条外键**，包括 Goose、River 和平台表。索引计数包含主键及唯一约束依赖的索引。这里统计结构，不代表线上规模或磁盘占用。

| 表名前缀 | 表数 | 表名前缀 | 表数 | 表名前缀 | 表数 |
|---|---:|---|---:|---|---:|
| eve | 35 | community | 19 | attendance | 18 |
| loan | 15 | exchange | 12 | welfare | 12 |
| sentry | 12 | identity | 9 | reminder | 8 |
| feedback | 6 | river | 5 | access | 4 |
| fittings | 4 | approval | 3 | market | 2 |
| skills | 2 | goose | 1 | platform | 1 |

**身份是主要的共享数据边界。** 按表名首个下划线前的前缀归组，59 条跨前缀外键全部指向 `identity_users`。其中 loan 25 条、sentry 10 条、reminder 9 条、feedback 6 条、exchange 3 条、access、community、welfare 各 2 条。三条贷款授信外键声明了级联删除。这是表结构事实，不表示应用会执行账号物理删除。表名前缀仅用于定位，服务注入、JSON 证据和逻辑关联不会全部反映在外键中。

[账号合并](../../internal/modules/identity/account_merge.go#L169)在同一事务中收集参与方预览并按确认结果执行。宿主分三处注册 [7 个基础参与方](../../internal/app/app.go#L696)、[贷款和提醒](../../internal/app/app.go#L888)、[反馈](../../internal/app/app.go#L920)，合计 10 个。这个协调关系解释了为什么不能只依据 Go 导入图拆库。新增持有用户数据的模块时需明确合并、保留历史、禁止转移或冲突拒绝的规则，并用同一套身份切换和事务回滚用例验证。

## 核心数据流和约束

| 场景 | 写入、读取和失败处理 | 后续改造必须保留 |
|---|---|---|
| 登录与访问 | [身份中间件](../../internal/modules/identity/module.go#L35)检查会话、资料门禁、能力，非安全方法还校验同源和 CSRF。宿主对部分 `.self` 做入口放行，[业务接口](../../internal/app/app.go#L344)继续按目标对象授权 | 登录、主角色和查看角色分开。管理员读权限不扩大为写权限。拒绝未知能力、无效绑定、越权访问和本人审批，页面隐藏不能替代服务端校验 |
| 同步与查询 | [EVE 队列](../../internal/modules/eve/sync.go#L57)抓取角色、合同、建筑等资料，SDE 提供名称和静态数据。钱包、损失、技能、配装和合同核对消费相应数据 | 传递主体和版本标识，后台载荷不带令牌。授权代次变化或证据不足时停止有风险的写入。行情不可用和金额为零要区分 |
| 本人申请 | [申请中心](../../web/src/member-next/live/requests/data.ts#L515)按当前账号与页面权限并行读三类来源，客户端合并。提交、撤回、补充仍调用各业务 API | 复合标识要包含来源和单号。可保留业务页发起上下文，不能将审批索引用作成员可见范围。兑换和出借不增加审批 |
| 经办人处理 | [注册器](../../internal/app/approval.go#L17)注入三类经办来源。[列表](../../internal/modules/approval/service.go#L481)并行取得授权范围，再按来源和授权筛索引。福利及兑换详情会重查来源，贷款可读索引单行。审核、回退、交付由相应业务接口执行 | 保留部分来源失败提示、过期标记、按人和筛选绑定的游标、版本冲突及经办审计。回退要重新核验合同、付款和担保，不能只改索引 |
| 补损、福利与兑换 | 来源冻结证据、金额、物品和编号。宿主接入 [合同读取与交付占用](../../internal/app/app.go#L651)。有合并编号时，[合并结算](../../internal/modules/welfare/settlement_aggregate.go#L179)在同一事务内占用合同、完成来源单和子项 | 保留历史编号和别名匹配、永久占用、不可自交付、已完成不可回退、撤回前检查未撤游戏合同等规则。外部结果未知时先核实 |
| 贷款 | [授信装配](../../internal/app/app.go#L775)组合出勤、收入、资产、抵押和合同。借贷模块处理资金池、额度、担保、借据、收付款和[审批回退](../../internal/modules/loan/approval_reversion.go#L81) | 区分批准、放款和还款。金额按原有精度和方向验证。重新打开单据时重新检查担保容量及付款意向，禁止由列表状态推断已付款 |
| PAP、奖励及预警 | [联盟 PAP](../../internal/modules/attendance/alliance_pap.go#L266)在事务外抓取完整快照，再发布到本地。[PAP 入账](../../internal/modules/exchange/conversion.go#L123)和[反馈采纳奖励](../../internal/modules/feedback/rewards.go#L76)借助宿主注入的事务接口写入账本。预警平台用量和奖励另有来源凭据 | 不完整快照不能覆盖上次完整结果。按来源去重，PAP 变更按差额入账。发分、采纳和记账任一失败应一起回滚。核对预警账务时同时验证游标和账本 |
| 通知与外部写入 | [提醒来源](../../internal/app/app.go#L925)汇集待办、结果、到期等事件。[扫描和发送](../../internal/modules/reminder/jobs.go#L36)分开，官方 QQ WebSocket 和群审批有独立后台循环。舰队通知由[渠道适配](../../internal/app/app.go#L260)分发 | 区分未发出、已送达、结果未知。结果未知不自动重发。确认发件权限、收件账号与军团范围，邮件详情不能泄漏到群消息。禁止用真实群发或真实付款做回归 |

上下文和历史兼容条件以[兼容与回退边界](../agent-compatibility.md)为准。上表区分现有实现与继续要求，不构成线上验收。

## 优先处理

P1 表示能造成业务误判、长期停滞或停服，建议进入首批整改。P2 表示条件性风险、性能或维护问题。下述“复现”仅指本机隔离验证，“推演”指从现有代码和配置得出的触发路径。

### P1-1 军团贷款在两种审批列表中归类不同 · 隔离复现

用测试资金池创建一笔军团贷款，转为 `approved`。同一经办人、同一军团范围，来源队列返回待发放 **0**、历史 **1**。对同一批来源快照建索引，匹配待发放 **1**。另用单条索引验证 `history=true` 可与 `bucket=fulfillment` 同时存在。没有执行放款。

- [来源查询](../../internal/modules/loan/approval.go#L119)仅把 `submitted` 分到待审批，其他状态归历史。[索引分类](../../internal/modules/approval/internal/store/index.go#L113)将未识别的状态默认分到待发放。通用的“批准后等合同”只适合部分来源。当前[分类测试](../../internal/modules/approval/internal/store/index_test.go#L9)没有军团贷款样例。
- “我处理的”也有独立差异。来源取最近一位审核或回退人，[快照](../../internal/modules/loan/internal/store/store.go#L333)收集所有参与者。该差异由代码核对，尚未用两位经办人复现。
- **建议**让来源明确返回队列分类、历史可见性、经办人范围和允许动作。既有贷款来源语义可作为初始对照，先确认“曾经参与”与“最后处理”的产品定义。双读对比列表、角标、详情、筛选与本人排除。不要通过全局修改 `approved` 影响福利发放。

### P1-2 无合并编号的历史结算可长期卡在处理中 · 隔离复现

在独立库创建一笔无合并编号、含一个兑换子项的历史批次。用测试回调模拟合同未完成，每轮只把下次检查时间调到当前。第 4 次将回调改为可完成。实际结果如下。

| 轮次 | 模拟合同 | 累计进入核验次数 | 子项与计数 | 批次 |
|---|---|---:|---|---|
| 1 | 未完成 | 1 | pending / 1 | processing |
| 2 | 未完成 | 2 | pending / 2 | processing |
| 3 | 未完成 | 3 | pending / 3 | processing |
| 4 | 已可完成 | **3** | pending / 3 | processing |

[逐项处理](../../internal/modules/welfare/settlement.go#L379)每次认领均增加 `attempts`，正常等待回到 pending。[认领 SQL](../../internal/modules/welfare/internal/store/settlement.go#L195)要求次数小于 3，人工重试只重置特定 failed 项。另一个待测窗口是子项进入 processing 后进程中断，批次能再次认领，子项不能按相同方式恢复。

**范围与处理**　[有合并编号的批次](../../internal/modules/welfare/settlement_aggregate.go#L106)先走独立分支，不能由此推断新版批次故障。先只读统计受影响的历史行数。把正常等待、技术失败、超时认领分开计数。恢复前重新核对合同与永久占用，保留原审计记录，禁止批量清零或直接标为完成。

### P1-3 通用队列的启动受 EVE 配置控制 · 隔离复现

[宿主](../../internal/app/app.go#L327)把出勤、福利和兑换交付、贷款评估、预警、角色清理、邮件与 QQ 提醒扩展交给 EVE 同步服务。[运行入口](../../internal/modules/eve/sync.go#L101)在 SSO 服务为空且 SDE 自动更新关闭时，直接返回，未执行 River 启动。配置允许未提供整对 EVE 应用参数，`SDE_AUTO_UPDATE` 默认开启。另一个独立条件是未启用 eve 时根本不创建该队列。

[就绪检查](../../internal/modules/system/service.go#L27)校验数据库平台元数据，不反映作业是否在消费。该条件与临时 ESI 超时不同，也没有证据说明生产已触发。QQ 连接、入群和审批投影等独立循环不能代替队列健康检查。

**验证**　独立库仅启用 system、identity、eve、access、loan，不配 SSO 并关闭 SDE 自动更新。就绪接口返回 200，启动 2.5 秒后队列表为 0 行。另直接运行相同条件的同步服务，调用在上下文取消前已返回，与跳过启动的代码分支一致。[贷款调度](../../internal/modules/loan/credit_jobs.go#L43)本应在启动时安排一次评估调度。此短窗口不作为生产积压量或业务延迟的测量。

**建议**由宿主管理通用任务运行时，EVE 和业务模块各自注册作业并声明必要能力。保留单进程，分开报告 API 就绪、任务启停原因、最老待执行任务和最近成功时间。测试 SSO 有无、SDE 开关、所需模块与停机重启组合，确保计划任务不重复。

### P1-4 发布脚本存在停服后未恢复的窗口 · 模板推演

[应用机脚本](../../deploy/activate-release.sh#L31)先停服务，再导出数据库、复制配置、切换链接和启动服务。磁盘不足或备份失败时可在停服后退出，脚本未在切换前恢复旧进程。[服务启动](../../deploy/glorynavy.service#L13)会运行 Goose 和 River 迁移，不能把所有失败都处理成切回旧二进制。

**建议**在停服前校验空间、工具和上一版可用性。区分停服前、停服后但未迁移、迁移已开始三个阶段。只有能确认原配置和原数据库仍兼容时才恢复旧服务，迁移后按恢复手册处置。在隔离环境注入备份失败、迁移失败、就绪失败，确认不会自动降级数据库。

## 第二批整改与扩容前置条件

### P2-1 审批投影的启动、降级与并发

1. **冷启动和恢复**　[首次重建](../../internal/app/app.go#L912)在 HTTP 监听前同步完成，使用无局部截止时间的上下文。首次全部成功才打开 `UseIndex`。后台 [Run](../../internal/modules/approval/projection.go#L29)启动时再次重建，随后每两分钟刷新。首次失败后未找到后台成功时重新打开该开关的路径。当前[列表](../../internal/modules/approval/service.go#L319)按选定路径返回，索引运行时报错也不会逐请求自动回退。建议按来源记录最后完整版本和失败原因，避免重复首轮工作，设计显式、并发安全的恢复条件。保留现有不可用来源与五分钟过期标记。
2. **刷新粒度**　[兑换变更](../../internal/app/app.go#L896)已有最长一秒的单行刷新和定期兜底。手动[按来源刷新](../../internal/modules/approval/refresh.go#L14)会校验经办权限后重建整个来源。建议先记录每来源行数、耗时与被阻塞时间，再将高频变更改为事务提交后按版本刷新，失败可对账。不能在来源写入失败时提前更新索引。
3. **旧快照覆盖新版本**　单进程有 [互斥锁](../../internal/modules/approval/projection.go#L50)。[全量替换](../../internal/modules/approval/internal/store/index.go#L44)在事务内先删再逐项写入，单条 upsert 的版本检查无法与已删除的数据比较。独立库对同一来源先写 v2 再写 v1，读回结果从 `v2 / fulfillment` 变为 `v1 / pending`。这里模拟了乱序提交结果，没有启动两套生产服务。多实例或新旧进程重叠前，必须在取快照前取得跨进程所有权，或用持久化代次拒绝陈旧发布，覆盖删除和局部刷新。风险是列表回旧，尚无重复支付证据。
4. **灰度与权限缓存**　[列表](../../internal/modules/approval/service.go#L348)使用 `useIndexFor(user)`，无专用详情适配器的[详情](../../internal/modules/approval/service.go#L778)直接看全局 `UseIndex`。用替身索引和来源分别返回 v1、v2，未入灰度的测试账号列表选中来源路径，贷款详情实际读到索引 v1。该分支还会使用[默认五秒范围缓存](../../internal/modules/approval/service.go#L89)，宿主有权限变更失效回调。应统一灰度条件，详情直接复核最新经办范围。覆盖角色撤回、成员换团和多进程失效。未据此认定发生过越权。

### P2-2 接口文档与实际路由有 9 处差异 · 隔离复现

使用已迁移的本机测试库，20 模块全部启用，从真实 [chi 路由](../../internal/httpapi/router.go#L51)遍历方法和路径，与解析后的 [OpenAPI](../../api/openapi.yaml) 逐项比较。实际注册 **258 个操作、215 条路径**，文档 **253 个操作、210 条路径**，两边匹配 **251 个操作**。不带数据库构造路由会漏掉同步和合同等条件路由，未用这种方式判定缺失。

| 只在实际路由中 | 只在 OpenAPI 中 |
|---|---|
| `GET /api/v1/attendance/alliance-pap/member-months` | `DELETE /api/v1/sentry/alert-grants/{id}` |
| `GET /api/v1/loan/credit` | `POST /api/v1/sentry/alert-grants` |
| `GET /api/v1/loan/guarantees/candidates` | — |
| `GET /api/v1/sentry/monitor-rewards` | — |
| `GET /api/v1/welfare/losses/prices` | — |
| `POST /api/v1/loan/cases/{id}/payments` | — |
| `POST /api/v1/sentry/keys/{id}/rotate` | — |

证据见 [attendance](../../internal/modules/attendance/http.go#L41)、[loan](../../internal/modules/loan/http.go#L28)、[sentry](../../internal/modules/sentry/http.go#L24)、[welfare](../../internal/modules/welfare/http.go#L37) 和[预警授权契约](../../api/openapi.yaml#L8634)。先确认预警旧接口是否退役，不能为对齐文档擅自开放计费操作。建议把方法与路径集合比较加入 CI，下一步补请求、响应、授权和错误格式校验。本轮未逐个向接口发起业务请求。

### P2-3 宿主同时承担装配、业务计算和可选模块初始化

[app.New](../../internal/app/app.go#L91)从第 91 行延续到约 990 行，涵盖 PAP 转换、舰队推送、合同对象范围、贷款证据计算和作业启动。该函数里有真实业务决策。例子是[贷款证据评分](../../internal/app/app.go#L782)，同一次策略变更可能需要触及宿主和贷款模块。

有连接池时在检查 community 是否启用前就[加载 QQ 配置](../../internal/app/app.go#L97)。读取函数对部分未初始化状态有防护，其他错误仍可能阻止启动。审批投影则根据来源数启用，与审批 HTTP 模块开关不同。在上述五模块启动测试中，没有启用 approval，数据库仍生成了贷款来源的投影运行记录。应逐项区分被其他模块依赖的能力、对外路由及后台任务。先为“仅 system”“关闭审批、开启贷款”“关闭 QQ、保留个人资料”等组合写启动测试，再拆装配函数。计分等业务规则归来源，宿主负责提供证据和串联接口。

### P2-4 前端聚合、错误处理和多处路由维护

**两个前端入口仍在共享实现。** 从 [站点入口](../../web/src/main.tsx) 和[新版成员入口](../../web/src/member-next/live/main.tsx)出发，用 TypeScript 语法树跟踪仓库内相对路径和 `@/` 的静态值导入、再导出及字面量动态导入。排除显式纯类型引用、第三方库和样式，合计可达 376 个源码文件。仅按静态值依赖检查，未发现文件级循环。此处统计代码可达性，不代表首屏下载量或实际启用页面。

- [新版成员路由](../../web/src/member-next/live/app.tsx#L25)直接加载 modules 下的审批、军团运营、权限管理和预警等页面。[军团运营](../../web/src/modules/system/operations-page.tsx#L3)及[预警](../../web/src/modules/sentry/page.tsx#L2)又引用 member-next 下的图表或概览组件。[审批工具](../../web/src/modules/approval/page.tsx#L49)也从新版目录动态加载。
- [通用英文词表](../../web/src/lib/locales/en.ts#L2)直接导入申请页目录中的三份业务翻译。通用层与页面目录有反向引用。共享实现能减少重复，单改成员区外框则无法保证页内表单和弹窗同步变化。
- 建议按用途逐步归位。图表等通用组件放共享层，业务翻译、数据访问和弹窗归各业务模块，入口只维护页面组合。保留 [member_preview 跳转白名单](../../web/src/app/member-entry.tsx#L16)、[账号切换清理](../../web/src/member-next/live/app.tsx#L78)和权限过滤，兼容期用两种入口验证同一单据的状态、字段和操作。

| 位置 | 观察结果 | 验收方式 |
|---|---|---|
| [申请中心数据](../../web/src/member-next/live/requests/data.ts#L153)与[列表](../../web/src/member-next/live/requests/index.tsx#L191) | 完整模式各来源并行，同一来源顺序追到最后一页，随后浏览器筛选排序。已有游标重复保护，后续页失败仍会让整类来源失去可显示结果。重新聚焦可能再读。工作台 recent 模式只读首批 | 用长历史和中间页失败测首屏请求数、字节及等待时间。优先提供按本人授权的分页摘要，保留成功来源，明确不完整结果。按时间、来源和单号稳定排序，禁止仅按单号合并 |
| [工作台](../../web/src/member-next/live/workbench.tsx#L303) | 普通成员同时显示“我的申请”和最近兑换时，两个查询键会读取同一兑换首屏，刷新周期分别为 60 秒和 30 秒 | 同账号、同权限、同参数共用原始查询，各自投影。验证首次只请求一次、账号切换清缓存，保留余额隐藏 |
| [贷款写入](../../web/src/modules/loan/api.ts#L41)与[结果检查](../../web/src/member-next/live/requests/loan-validation.ts#L39) | 部分写入抛出普通 Error，丢失状态和请求编号，成功体依赖类型断言。新建流程已有 ID 校验及未知结果保护，部分判断依赖提示文案。直接调用的写入也不能仅靠查询缓存监听错误 | 采用结构化错误与响应校验，直接调用也显式处理会话失效。模拟 401、403、409、非 JSON、超时和返回体缺失。未知结果先回查，禁止自动重复提交 |
| [模块声明](../../web/src/app/module-registry.ts#L45)与[成员路由](../../web/src/member-next/live/app.tsx#L281) | 核对了 29 个成员页面，新版均有对应入口。注册元数据和新版组件装配分开维护，另有兼容入口。现有版本过滤和换号清缓存需要保留 | 建立页面 ID、权限、路径、懒加载组件一致性测试。先验证登录跳转、深链和回退，再决定淘汰哪些兼容实现 |
| [官网路径](../../web/src/lib/public-paths.ts#L3)与[网关](../../deploy/edge-https.conf#L70) | 6 个公开页面 × 2 种语言。官网预渲染与发布检查、网关需要同步路径清单 | 静态构建核对 12 个公开地址和对应语言，保证成员路径不进入公开索引。保留公开与成员构建的独立回退能力 |

### P2-5 容量、发布来源与灾备

- [数据库连接池](../../internal/config/config.go#L66)默认上限 10，[River](../../internal/platform/jobs/jobs.go#L22)有 10 个队列，各队列最大并行数合计 12。HTTP、同步、投影和任务共用池。并行数不等于持续占用的连接数，不能据此判定容量不足。建议压测同时打开审批、申请历史、批量同步和通知扫描，记录连接等待、请求 p95、最老任务年龄、快照时间与异常来源。按观测决定隔离池或独立 worker 的必要性。
- [分支检查](../../scripts/check-production-branch.mjs)与[发布构建](../../scripts/build-release.mjs)是分开的入口。激活脚本检查包标记与校验清单，单靠 main 和 clean 标记不能证明提交已推送。生产入口应核对预期远端提交、构建元数据、前后端版本与清单，显式区分回退。未检查外部 CI 是否已补齐。
- [网关模板](../../deploy/edge-api-upstream.conf)只列一个 API 上游。[应用激活](../../deploy/activate-release.sh#L51)检查本机就绪，[静态激活](../../deploy/activate-edge-release.sh#L40)检查网页。应从公网入口补无副作用的动态接口检查，区分页面成功、上游无法连接、会话被拒绝、队列停滞。模板不能证明生产当前拓扑或历史 502 的原因。
- [轮换说明](../storage-retention.md)记录了历史隔离恢复和归档可读性检查。仍需按 [OPS-01](../backlog.md)核对持续备份计划、异机保留和最近独立恢复证据，实测恢复耗时及可接受的数据丢失窗口。不得用清理任务成功代替可恢复性。

## 推进顺序与停止条件

| 建议批次 | 交付内容 | 通过标准 |
|---|---|---|
| 12.2 业务状态与审批读模型 | 先冻结来源状态表、经办人含义、灰度和双读比较规则，给旧批次补重现用例。先对照再切换 | 对同一个人、军团、筛选与游标，三来源的列表、角标、详情、可执行动作一致。甲审批乙回退、批准后已交付、免审兑换、取消待处理、贷款待放款分别验证。旧批次连续等待后仍可完成，中断恢复不重复交付 |
| 随后处理运行与发布 | 分离通用任务启动、业务能力开关、健康观测。发布前置校验与分段恢复可独立并行 | 开关组合不影响无关任务，禁用原因可见。首次重建失败后可恢复。旧刷新不能覆盖新版本。独立环境演练停服、备份失败、迁移失败及上游不可达 |
| 接口、前端和宿主整理 | 纠正契约差异，统一错误处理和查询键，按实际时延决定分页摘要。逐块迁出宿主业务计算 | 路由差异有明确处置，关键响应有结构校验。相同请求不重复，长历史无需首次拉完。用户切换无串数据，回滚不改变旧单据、权限和历史编号 |

首批优先复用现有 [reviewqueue](../../internal/platform/reviewqueue/queue.go)、来源 API、索引及双读差异记录。先在隔离库用固定数据对比，确认业务口径后才考虑受控灰度。在索引已启用时，账号清单留空会让全部账号进入索引路径。遇到权限范围扩大、重复入账、历史编号或占用丢失、未解释的分类差异，应停止切换，保留原业务事实与审计，不能靠重写历史单据消除差异。

**暂缓**　拆分数据库、引入独立工作流引擎或消息中间件、全量改写前端、把所有审批和申请合成一张可写表。只有出现独立扩缩容或故障隔离的实测需求，再评估独立 worker 进程。涉及跨进程刷新、外发和扣款时，先验证所有权、重复执行和对账。

## 验证记录

- 构建依赖来自 `go list -f '{{.ImportPath}} {{join .Imports " "}}' ./internal/... ./cmd/...`，再逐模块核对清单和宿主回调。GitNexus 索引提交与 HEAD 相同，全文查询扩展不可用，未把索引当作未提交代码的完整快照。
- `go vet -p 2 ./...` 通过。前端在 web 目录运行 `node node_modules/vitest/vitest.mjs run src --maxWorkers=3 --reporter=dot`，77 个测试文件、321 项通过。
- 两个激活脚本的 Bash 语法检查通过。[联盟 PAP 快照](../../deploy/test_seat_pap_snapshot.py)4 项通过。[轮换测试](../../deploy/test_rotate_storage.py)13 项按[仓库现有 Windows 兼容做法](../ui/member-rollout.md#L45)在临时目录通过，目录联接模拟符号链接，校验清单使用 LF，未执行 Linux 文件锁、真实备份清理或恢复。
- 使用临时 PostgreSQL 和各测试的独立 schema 运行 `go test -p 3 -count=1 -timeout=15m -json ./...`。按顶层测试计，**772 项通过，0 失败，5 项跳过**。跳过项为成员浏览器、成员联调站、官方 QQ 实连、超大同步历史执行计划、公开战报实连。未把子测试或无测试文件的包重复计数。临时数据库均已停止。
- 临时 Go 测试覆盖层调用真实模块注册、`chi.Walk` 和 YAML 解析，验证贷款分类、索引乱序替换、结算等待、模块开关和任务启动。灰度详情使用测试替身，结算外部合同使用测试回调。探针用于记录实际结果，探针运行成功不表示缺陷已经修复。未将临时探针加入产品代码。
- 本轮不含线上数据分布、当前发布版本、远端拓扑、真实 EVE 跳转与交付、实际消息送达、浏览器逐页操作、吞吐压测和备份恢复演练。架构审查覆盖模块及关键流程，未逐行证明所有业务分支无缺陷。
