# 预警平台共享组件上线

2026-11-30 在公网边缘发布静态前端 `v0.1.0-sentry-shared-console-20261130`，源码为干净、已推送的 main `4e3feeadc606987e6834c09cd9c28257cc315f1d`。[代码变更](https://github.com/xiaqijun/GloryNavy_Seat/pull/2)

归档 SHA256 为 `39a48f9185125fdba0c2c73d467594d4359db8365f0a71ddb8c0f4d956a68475`。边缘脚本校验 149 个文件后切换当前版本，OpenResty 配置校验通过。

上线后首页、`/sentry` 和入口脚本 `/assets/index-BW41jYZm.js` 均返回 200，响应字节与归档一致。公开登录状态返回 200，接入设置的匿名请求返回 401。登录后的接入、令牌和收费表单通过本地模拟接口验收，153 项前端测试通过。

回退时通过标准边缘脚本激活 `v0.1.0-qq-join-after-corp-20261126`。
