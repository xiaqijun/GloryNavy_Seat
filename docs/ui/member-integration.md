# 9.12.2 成员区后端合并与联调

2026-12-16，供本地开发与上线前核对使用。保留[上一阶段的 28 条路由清单](member-parity.md)，公开首页和旧版成员入口仍然有效。

## 合并范围

本地 `main` 从 `cf86319` 快进到本轮获取的 `origin/main`（`ceee8cb`），相差 73 个提交。合并前按文件校验工作区快照，合并后复核 261 个原有变更文件。保留独立的 `/member.html#/` 和旧版导航，沿用线上已核对的反向代理路径。测试库从空 schema 运行正式迁移至 120。此步骤没有执行生产迁移、推送或切流。

| 检查对象 | 核对方式 | 结论与边界 |
| --- | --- | --- |
| 运行配置 | 只读核对生产模块、游戏环境、数据库版本和站点入口 | Tranquility，20 个启用模块，迁移 120。首页、登录入口返回 200，未登录请求模块、钱包汇总、入群选项和预警接入设置均返回 401 |
| 业务参数 | 将生产非敏感参数映射到本地演示账号、军团和测试群 | 5 个角色、1 个启用群、游戏内邮件 4 类事件、普通邮件 17 类事件。核对 PAP、奖励、兑换、市场、预警计费及贷款配置。地址、身份、授权材料均用本地测试值 |
| 钱包 | 正式工作台现有登录账号与同月有效角色流水只读对账，隔离库另检查接口字段 | 军团税、市场净额均与页面一致。军团税为正税款之和，市场净额为卖出减买入与市场费用。负净额用本地样本验证 |
| 入群 | [群配置和入群宿主](../../internal/app/member_group_test.go)、[成员资料与审批流程](../../internal/modules/community/qq_group_admission_test.go) | 在隔离库保存 QQ 官方邀请链接并重读，验证入群码、未填写资料、禁用群、重复申请、账号隔离。入团前等待和入团后自动审批使用本地模拟 QQ 服务 |
| 预警 | [接入设置测试](../../internal/app/member_sentry_connection_test.go) | 真实宿主和本地 HTTP 服务验证管理员保存、重启后重读、相同地址留空保留凭据、版本冲突和权限拒绝。没有连接正式预警服务 |
| 贷款 | 核对新申请与历史数据分支 | 新抵押按所选物品合计价值的 80% 判定覆盖额，历史缺少覆盖金额的记录沿用原贷款池折算参数 |

## 合并后的回归

- 登录跳转仅保留已知错误和支持的语言，合同编号与筛选不进入公开地址。军团运营页面统一处理加载和错误状态。
- 配装库按工具栏、列表和详情分别布局。旧版恢复按槽位排列的装备列表，新版导入操作位于分栏上方。
- 更新预警密钥只替换本次选中的记录。其他记录在刷新完成前保持可见。修改价格时，只有手动切换收费开关才提交 `charging_enabled`。连接不可用时显示的有效状态不能覆盖已存开关。
- 演示模式可将群配置保存在一次性数据库。独立 EVE 模式仍拒绝此写入。机器人配置、真实发信、实际入群审批及保存到游戏不对演示站开放。
- ESI 迁移测试直接对比迁移前后的数据库到期时刻，避免把迁移耗时算作额度损失。数据库全量迁移与回退测试的时限调整为 5 分钟。合同重试测试将任务设为已到期一秒，消除数据库与 Go 时钟的微小差异。生产调度间隔与交易规则未因这些测试改动而调整。
- 两条预警价格更新接口分别登记在 `/api/v1/sentry/alert-pricing` 和 `/api/v1/sentry/time-pricing`。修正了 OpenAPI 中两个 PUT 挂在同一路径下的问题。

## 复验方法

从仓库根目录使用[本机演示站](../development.md#member-stage)和新的隔离 PostgreSQL。先运行 `node web/tooling/member-stage-check.mjs`。演示脚本会修改测试角色授权、配装等数据，重复测试需要重新创建演示库。群链接保存走本地接口，多群等待、旧服务缺失、渠道投递和部分异常场景保留回放。

在已配置独立 `TEST_DATABASE_URL` 的开发环境运行下列命令。宿主测试使用模拟身份，预警探测仅访问本次测试启动的 HTTP 服务。

```sh
go test -count=1 -timeout=15m ./internal/app -run 'TestMemberGroupApplicationHost|TestMemberSentryConnectionPersistence|TestLocalStageRoutes|TestQQGroupAdmissionOptionsAvailableBeforeJoiningCorporation'
go test -count=1 -timeout=15m ./internal/modules/community -run 'TestQQGroupAdmission|TestQQGroupJoinURL'
go test -count=1 -timeout=15m ./internal/modules/eve -run 'TestWalletTaxPaidAndMarketSaleProceeds|TestWalletSpeedsExcludeTransfers'
go test -count=1 -timeout=15m ./internal/modules/eve/internal/esiclient -run TestSlidingMigrationPreservesOutstandingBudget
go test -count=1 -timeout=20m -run 'Test.*Contract' ./internal/modules/eve
```

在 `web` 下运行 `npm test`、`npx tsc -b`。普通演示站保持默认空渠道设置。本次另用生产参数的脱敏副本核对已配置状态，不复制正式成员、游戏授权或发信凭据。

## 本轮实测

- 2026-12-16，生产参数副本和本地 Go 宿主通过完整成员区流程。管理员在 1920×1080 与 390×844 依次打开 28 条路由，普通成员直达 9 条受限入口均被拒绝。另用专员和未完善资料账号验证授权、撤销、切换账号和退出登录。
- 实测配装导入、替换和创建技能方案，库存和收费编辑，贷款超额、撤销、出借及取消。对外请求限定到本地模拟服务。外部渠道及部分失败分支使用回放，未真实发放、投递或调用游戏写入。
- 预警接通本地模拟服务时改价成功。手动关闭、再开启收费时，模拟服务分别收到一次同步请求，刷新后状态一致。另以数据库开关开启、未配置远端的隔离站复测，改价后数据库开关仍为开启。
- 前端 56 个测试文件共 215 项通过，类型检查、打包、公开首页预渲染通过。旧版抽取本次涉及的页面测试，分轮去重共 180 项通过，电脑和手机视口各 90 项。最终另复测合同匿名跳转、配装列表和运营跳转两种视口。静态检查 0 错误，21 条警告。
- OpenAPI 严格解析通过，207 条路径、239 个操作，操作标识无重复，内部引用有效。
- 后端使用隔离 PostgreSQL 跑 `go test ./...`，34 个含测试的包首轮 27 个通过。复查超时、测试配置和时间判断后分批重跑，累计 33 个整包通过。剩余 EVE 包整包复跑仅合同响应中断后的重试失败，差值为 176.6 微秒。调整测试时间后重跑该包全部 24 项合同测试，均通过。最后一次调整后未再重跑整个 EVE 包。

## 验收边界

实机、QQ 实际入团事件、预警远端鉴权及对外投递仍按[待办](../backlog.md#seat-viewport-plan)跟进。桌面与手机视口回归不能代替真机或外部平台验收。
