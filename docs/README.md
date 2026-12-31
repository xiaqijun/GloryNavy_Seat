# 项目文档

[12.2.11 审批与合并发放状态同步](history/approval-refresh-12211.md)记录并发刷新、权限收窄、个人申请和生产样本回放结果。

[12.2.10 贷款审批与付款一致性](history/loan-consistency-12210.md)记录审批筛选、担保权限、合同时间、分期和提醒的联调。

[12.2.9 贷款放款与还款核验](history/loan-payments-1229.md)记录合同选择、部分还款、结清、权限与提醒的验证范围。

[12.2.8 申请进度与入金核验](history/member-delivery-1228.md)记录合批收件人、结果提醒、抵押交付和出借合同核验的联调。

[12.2.7 合同占用与发放复核](history/contract-claims-1227.md)记录贷款占用、合批收件角色、兑换退款及隔离联调。

[12.2.6 发放前复核](history/handoff-recheck-1226.md)记录单笔合同、原接收角色、复制按钮和异常凭证的联调结果。

[12.2.5 审批回退与单笔发放](history/approval-recheck-1225.md)记录恢复资格、复查历史合同和兑换防重的联调依据。

[12.2.4 审批故障恢复与交付核验](history/approval-recovery-1224.md)记录权限、过期数据、原合同保护、重试与生产配置联调。

[12.2.3 合并发放](history/settlement-integrity-1223.md)记录历史原单定位、取消与交付保护、生产核验及回退方式。

[12.2.2 审批一致性](history/approval-consistency-1222.md)记录隔离回放、生产发布前后对照、回退方式及待验收项。

[12.2 合并发放防重](integrations/welfare.zh-CN.md#duplicate-check)说明候选合同范围、管理员核对与单笔交付保护。见[上线与回退记录](history/duplicate-check-20261227.md)。

[12.1 全系统架构审查](plans/system-architecture-12-1.zh-CN.md)汇总 20 个模块的依赖、关键数据流、隔离复现结果和整改顺序。

[合并合同核验状态](history/contract-check-20261226.md)记录四种核验结果的发布、定时复查和回退版本。

[合并发放的原合同复核](history/settlement-recheck-20261225.md)记录后台发布、生产数据核对和回退目标。

[申请中心与审批、结算修复上线](history/application-center-release-20261225.md)记录部署版本、验证结果和回退目标。

[11.3 申请中心业务接入](ui/application-center.md#113-正式业务接入)说明九类申请入口、本人待办、来源权限、合并领取及本地验证方式。

[11.2 申请中心设计预览](ui/application-center.md)包含桌面与手机布局、9 类发起表单、个人待办、办理记录和本机预览方法。

[11.1 申请流程盘点](plans/application-flows-11-1.zh-CN.md)梳理 7 类需审批申请、2 类免审批业务、独立工单和入群流程，列出发起入口、经办权限、合同交付、撤销回退及[下一阶段验收项](backlog.md#application-center-112)。

[12 月 25 日成员区检查](history/member-ui-check-20261225.md)记录正式站只读结果、PAP 发放范围、邮箱与估价回归、建筑编号和快递路线超时。

[成员区 React 与组件库迁移](ui/member-ant.md)记录第十阶段的版本、预览基线、[10.4 成员区设计变量](ui/theme.md#成员区设计变量)、[10.5 通用基础控件](ui/member-ant.md#105-通用基础控件)、[10.6 下拉与搜索选择](ui/member-ant.md#106-下拉与搜索选择)、[10.7 弹窗、抽屉与确认框](ui/member-ant.md#107-弹窗抽屉与确认框)、[10.8 表格与数据列表](ui/member-ant.md#108-表格与数据列表)、[10.9 业务表单与专用选择器](ui/member-ant.md#109-业务表单与专用选择器)、[10.10 按钮与选择控件](ui/member-ant.md#1010-按钮复选框单选框与开关)、[10.11 导航、日期、排序与行选择](ui/member-ant.md#1011-导航日期排序与行选择)、[10.12 合同分组、贷款明细与每日数据](ui/member-ant.md#1012-合同分组贷款明细与每日数据)、兼容范围和本地验收方法。

[成员区框架与业务页面](ui/member-foundation.md)包含 9.1–9.2 模拟预览、9.3 工作台和账户、9.4 审批与成员服务、9.5 军团页面、9.6 作战训练与资产服务、9.7 贷款与成员工具、9.8 军团运营与系统管理、[9.9 本地接口联调](development.md#成员区浏览器联调)、[9.10 独立测试站](development.md#member-stage)、[9.11.1 补损与审批验证](ui/member-foundation.md#member-welfare-check)、[9.11.2 贷款验证](ui/member-foundation.md#member-loan-check)、[9.11.3 考勤与舰队验证](ui/member-foundation.md#member-attendance-check)、[9.11.4 合同与资产服务验证](ui/member-foundation.md#member-trade-check)、[9.11.5 成员、建筑与训练验证](ui/member-foundation.md#member-organization-check)、[9.11.6 军团运营、奖励与预警](ui/member-foundation.md#member-operations-check)、[9.11.7 系统管理](ui/member-foundation.md#member-administration-check)、[9.12.1 新旧功能对照](ui/member-parity.md)、[9.12.2 后端合并与全量联调](ui/member-integration.md)、[9.12.3 生产配置联调](ui/member-integration-9123.md)、[9.12.4 候选包与入口验收](ui/member-candidate.md)、[9.12.5 网关切换与回退](ui/member-rollout.md)、[9.13 按账号试用新版](ui/member-preview.md)、[9.14 生产灰度预检](ui/member-production-check.md)、[全员发布与回退](history/member-all-release-20261217.md)，以及桌面与手机检查方法和联调范围。

开发与迁移时按模块查阅[业务兼容与回退边界](agent-compatibility.md)。

[全站页面检查与修复记录](ui/page-audit-20261214.md)列出 29 个页面的检查范围与验证边界。线上版本见[12 月 14 日发布与回退记录](history/seat-page-fixes-release-20261214.md)。

公开军团首页已更新，见[章节场景与公开战绩](ui/homepage.md)、[战绩上线验证](history/gnv-arrival-release-20261213.md)和[五屏招募记录](history/gnv-recruit-release-20261213.md)。

工作台短屏分列已发布：[2026-12-03 底部入口可见性与生产验证](history/workspace-short-screen-release-20261203.md)。

QQ 机器人切回官方：[中文指南](integrations/qq-official.zh-CN.md) / [English](integrations/qq-official.en.md)，隔离数据库验证已通过，当前运行配置见[项目状态](project-status.md)。

预警计费：[2026-10-24 累计取整修复与迁移边界](history/sentry-billing-rounding-20261024.md)（待发布；不修改历史余额）。

LP 工具：[使用与接口](integrations/lp.zh-CN.md) / [English](integrations/lp.en.md) / [页面布局](ui/lp.md)。

兑换在审批中心不可见：[2026-10-21 原因、修复与验证](history/exchange-approval-visibility-20261021.md)。

官网 SEO/GEO 见[中英文页面与抓取边界](ui/homepage.md)、[站长验证与提交步骤](operations/public-search.md)及[早期发布记录](history/public-home-seo-20261020.md)。

联盟 PAP 采集已迁到香港：[2026-10-20 迁移与恢复记录](history/pap-collector-hk-20261020.md)。

联盟 PAP 绑定数量与失败快照修复：[2026-10-20 发布记录](history/alliance-pap-bindings-20261020.md)。

联盟 PAP：[成员昵称修复与验收](history/alliance-pap-nickname-20261020.md)。

成员操作：[站内使用帮助](https://seat.glorynavy.com/help) · [完整中文指南](user-guide.zh-CN.md) · [帮助页面与内容维护](ui/help.md)。域名配置见[正式域名迁移](history/domain-migration-20261020.md)，实际发布状态见[项目状态](project-status.md)。

最新交付：[公开首页层级优化（2026-10-20）](history/public-home-ux-20261020.md) / [公开首页分屏翻页（2026-10-19）](history/public-home-pages-20261019.md) / [公开首页招募内容整理（2026-10-19）](history/public-home-content-20261019.md) / [公开首页视觉强化（二轮，2026-10-19）](history/public-home-impact-20261019.md) / [公开首页优化（2026-10-19）](history/public-home-20261019.md) / [同一奖励多份兑换（2026-10-19）](history/exchange-quantity-20261019.md) / [旗舰补贴整体优化（2026-10-19）](history/capital-subsidy-20261019.md)。

- 意见反馈：[中文指南](integrations/feedback.zh-CN.md)、[English](integrations/feedback.en.md)、[页面布局](ui/feedback.md)、[撤销发布记录](history/feedback-withdrawal-20261026.md)。

- [快递服务](integrations/courier.zh-CN.md) / [English](integrations/courier.en.md) / [页面](ui/courier.md)：HA Logistics 路线、估价与合同复制。

提醒模块：[中文](integrations/reminder.zh-CN.md) / [English](integrations/reminder.en.md) · [页面](ui/reminder.md)，首批待审批游戏邮件，默认关闭。

角色定期清理：[中文](integrations/corporation-cleanup.zh-CN.md) / [English](integrations/corporation-cleanup.en.md)，由成员页管理员配置，默认关闭。

接入方案与阶段状态：[EVE Sentry 本站接入](plans/eve-sentry-integration.zh-CN.md)（SENTRY-01，已部署；[2026-10-20 收费核查](history/sentry-billing-audit-20261020.md)发现消费写入失败与分段取整偏高，待修复）；[军团贷款与个人贷款](plans/loans.zh-CN.md)（LOAN-01，2026-10-06 已进入本地首期实现，尚未生产发布）。

GloryNavy 是面向 EVE Online 国际服 Tranquility 的自研军团管理平台。更新：2026-09-23。

## 先看这里

| 目的 | 入口 |
| --- | --- |
| 当前生产版本、已上线功能和验证边界 | [项目状态](project-status.md) |
| 成员、专员的实际操作步骤与常见问题 | [使用指南](user-guide.zh-CN.md)、[站内使用帮助](https://seat.glorynavy.com/help) |
| 尚未完成、需联调、需核实与暂停的事项 | [待办清单](backlog.md) |
| 本地启动、配置、迁移与调试 | [开发指南](development.md) |
| 发布、备份、反代、证书与恢复 | [生产部署](deployment.md)、[存储保留与清理](storage-retention.md) |
| 成员区 10.1–10.12 | [组件与交互](ui/member-ant.md)、[合同](ui/contracts.md)、[贷款](ui/loan.md)、[钱包](ui/wallet.md)、[生产验证与回退](history/member-ui-20261223.md) |
| 工作台钱包与短屏布局 | [工作台](ui/workspace.md)、[个人钱包](ui/wallet.md)、[发布验证与回退](history/workbench-wallet-20261221.md) |
| 已采用技术及可选组件 | [技术栈](tech-stack.md) |
| 模块边界与新增模块 | [架构](architecture.md)、[模块开发](module-development.md) |
| 行为与 API | [OpenAPI](../api/openapi.yaml)、[中英文接入目录](integrations/README.md) |
| 文档和交付维护 | [贡献约定](../CONTRIBUTING.md)、[变更记录](../CHANGELOG.md) |

## 功能指南

| 功能 | 文档 |
| --- | --- |
| 公开军团首页与数据 | [中文](integrations/public-corporation.zh-CN.md) / [English](integrations/public-corporation.en.md) · [页面](ui/homepage.md) |
| 登录与本站会话 | [中文](integrations/eve-login.zh-CN.md) / [English](integrations/eve-login.en.md) · [页面](ui/login.md) |
| 默认登录 scopes | [中文](integrations/seat-login-scopes.zh-CN.md) / [English](integrations/seat-login-scopes.en.md) |
| 多角色参考与规则 | [中文](integrations/seat-multi-character.zh-CN.md) / [English](integrations/seat-multi-character.en.md) · [页面](ui/account.md) |
| 账号合并 | [中文](integrations/account-merge.zh-CN.md) / [English](integrations/account-merge.en.md) |
| NapCatQQ / OneBot | [中文](integrations/qq-onebot.zh-CN.md) / [English](integrations/qq-onebot.en.md) |
| QQ / KOOK 资料 | [中文](integrations/community-profile.zh-CN.md) / [English](integrations/community-profile.en.md) |
| 本站权限与成员范围 | [中文](integrations/seat-authorization.zh-CN.md) / [English](integrations/seat-authorization.en.md) · [页面](ui/access.md) |
| ESI 后台同步 | [中文](integrations/esi-sync.zh-CN.md) / [English](integrations/esi-sync.en.md) · [页面](ui/sync.md) |
| ESI 客户端与令牌观测 | [中文](integrations/esi-client.zh-CN.md) / [English](integrations/esi-client.en.md) |
| 限流窗口与预算 | [中文](integrations/esi-rate-limits.zh-CN.md) / [English](integrations/esi-rate-limits.en.md) |
| SDE 名称与静态参考 | [中文](integrations/sde-names.zh-CN.md) / [English](integrations/sde-names.en.md) |
| 官方游戏术语 | [中文](integrations/eve-terminology.zh-CN.md) / [English](integrations/eve-terminology.en.md) |
| 个人 / 军团合同 | [中文](integrations/contracts.zh-CN.md) / [English](integrations/contracts.en.md) · [页面](ui/contracts.md) |
| 个人 / 军团钱包 | [中文](integrations/wallet.zh-CN.md) / [English](integrations/wallet.en.md) · [页面](ui/wallet.md) |
| 吉他估价与合同估价 | [中文](integrations/market.zh-CN.md) / [English](integrations/market.en.md) · [页面](ui/market.md) |
| 活动、在线与军团 PAP | [中文](integrations/attendance.zh-CN.md) / [English](integrations/attendance.en.md) · [页面](ui/attendance.md) |
| 联盟 PAP 服务同步 | [中文](integrations/winterco-pap.zh-CN.md) / [English](integrations/winterco-pap.en.md) |
| 配装库与游戏保存 | [中文](integrations/fittings.zh-CN.md) / [English](integrations/fittings.en.md) · [页面](ui/fittings.md) |
| 技能与达标检查 | [中文](integrations/skills.zh-CN.md) / [English](integrations/skills.en.md) · [页面](ui/skills.md) |
| 舰船损失 | [中文](integrations/character-losses.zh-CN.md) / [English](integrations/character-losses.en.md) |
| 福利与自动合同核验 | [中文](integrations/welfare.zh-CN.md) / [English](integrations/welfare.en.md) · [页面](ui/welfare.md) |
| 果壳币、奖励库与兑换 | [中文](integrations/exchange.zh-CN.md) / [English](integrations/exchange.en.md) · [页面](ui/exchange.md) |
| 军团与个人贷款 | [中文](integrations/loan.zh-CN.md) / [English](integrations/loan.en.md) · [页面](ui/loan.md) |
| 审批中心 | [中文](integrations/approval.zh-CN.md) / [English](integrations/approval.en.md) · [页面](ui/approval.md) |

审批中心重构方案：[统一读模型与来源适配器](plans/approval-center-refactor.zh-CN.md)。该文档是待实施设计，不代表已完成迁移或生产切换。
| 工作台与系统页 | [页面](ui/system.md) |
| 军团运营面板 | [页面](ui/operations.md) |
| 管理员成员资料 | [页面](ui/members.md) |

已上线功能的真实游戏验证仍需单独记录。联盟 PAP 自动兑换代码已发布，生产当前保持手动模式；不能将“定时同步”理解为“自动发币”。

## UI 与来源

- [界面主题](ui/theme.md)：跟随系统、浅色与暗色，浏览器偏好及模块适配。

- [主导航](ui/navigation.md)：业务分组、入口顺序、权限过滤和手机交互。
- [通用设计规则](ui-design-rules.md)记录 SEAT 的视觉基准与项目适配，具体排版见各页面说明。
- [Apple 人机界面指南研读](ui/apple-hig-study.zh-CN.md)包含官方各分类的中文摘要和 SEAT 排版示例。
- [手机成员区设计规范](ui/mobile.md)覆盖导航、页面模板、触控交互与验收范围，当前处于独立原型评审阶段。
- [成员区布局模板](ui/layout-templates.md)提供 11 类布局、28 个可切换的桌面与手机页面及对应试用任务。
- [中英文界面](ui/language.md) / [English](ui/language.en.md)：固定文案、日期与数据名称边界。
- [第三方声明](third-party-notices.md)、[图片来源](../web/public/images/README.md)：许可证与资源出处，不能作为无用文档清理。
- [UI 审查截图对照表](ui/reviews/README.md)可按原文件名查找合并后的截图和归档来源。
- [全站卡片检查](ui/card-space-review.md)、[排版回归](ui/layout-review-2026-09-20.md)、[图表检查](ui/chart-review-2026-09-22.md)、[术语审查](ui/game-terminology-audit-2026-09-20.md)：保留带日期的验收证据，当前行为以页面指南为准。
- [数据库性能](database-performance.md)、[生产耗时原始检查](reviews/production-query-performance-2026-09-22.md)。

## 历史、调研与方案

[历史目录与清理说明](history/README.md) / [截至 2026-09-23 的交付记录](history/project-status-through-2026-09-23.md)。阶段验收、早期技术调研、PAP 草案和配装排版调研均已集中到 `docs/history/`，只作为来源和决策证据；历史“未发布”“待联调”不直接作为当前待办。

当前仍需查阅的方案仅保留在 `docs/plans/`，集成行为以 `docs/integrations/` 为准。

## 文档职责

`project-status.md` 只维护当前结论；`backlog.md` 集中维护未完成事项及验收条件；历史发布证据进入 `history/`。模块运行与权限契约维护在 `integrations/` 双语指南；UI 规则和页面适配分开。方案、来源和历史测试不伪装成当前实现或本轮验证。

新增或删除文档要更新入口及相对链接。官方资料的核验日期按实际调研保留，整理文档不等于重新查证上游 API。依赖与配置分别以仓库锁文件、环境示例和运行指南为准。
