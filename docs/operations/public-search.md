# 官网收录与站长验证

公开站点为 [seat.glorynavy.com](https://seat.glorynavy.com/)。运营人员只需提交一份[站点地图](https://seat.glorynavy.com/sitemap.xml)，其中列出中文和英文的首页、入团指南、舰队活动与战绩。不要提交登录、成员地址、搜索参数或章节锚点。

## 上线后检查

在仓库根目录运行 `node scripts/check-public-search.mjs`。脚本只发匿名 GET，检查 6 个规范网址、语言互链、结构化数据、[抓取规则](https://seat.glorynavy.com/robots.txt)、[公开摘要](https://seat.glorynavy.com/llms.txt)及 4 个禁止收录的入口。也可传入本地双入口产物的预览地址，例如 `node scripts/check-public-search.mjs http://127.0.0.1:5173`。

站点地图完整地址可直接复制。

```text
https://seat.glorynavy.com/sitemap.xml
```

## 首次验证

使用组织持有的站长账号。验证值由各平台在实际账号内生成。不要分享密码、会话或提交密钥。DNS 记录由有权限的管理员按平台给出的主机名和记录值添加，已有的站点解析与邮箱记录保留不变。若提示同名 CNAME 冲突，改用其他验证方式或已验证的父域，不替换现有解析。

| 平台 | 验证路径 | 提交与复查 |
| --- | --- | --- |
| [Google Search Console](https://search.google.com/search-console) | 添加网域资源 `seat.glorynavy.com`，按[所有权验证](https://support.google.com/webmasters/answer/9008080)使用 DNS。已有父域验证的管理员可先检查是否自动验证 | 在[站点地图](https://support.google.com/webmasters/answer/7451001)提交完整地址。用网址检查核对中英文首页和两个主题的规范网址 |
| [Bing Webmaster Tools](https://www.bing.com/webmasters/) | Google 验证后可按[添加与验证站点](https://www.bing.com/webmasters/help/add-and-verify-site-12184f8b)从 Search Console 导入，也可按 Bing 给出的 DNS 记录单独验证 | 在 Sitemaps 查看是否已导入，未列出时提交上述地址 |
| [百度搜索资源平台](https://ziyuan.baidu.com/site/index) | 在站点管理添加 HTTPS 站点。使用账号当前支持的验证选项，优先选 DNS 验证 | 在[普通收录](https://ziyuan.baidu.com/linksubmit/index)检查可用权限。若未开放 Sitemap 提交，按页面提供的手动方式提交下方规范网址 |

```text
https://seat.glorynavy.com/
https://seat.glorynavy.com/recruitment/
https://seat.glorynavy.com/fleet-activity/
https://seat.glorynavy.com/en/
https://seat.glorynavy.com/en/recruitment/
https://seat.glorynavy.com/en/fleet-activity/
```

保留所有权验证记录。首次提交后分别看抓取时间、可索引状态、搜索引擎所选的规范页、收录数量及异常原因。按月对比品牌词、EVE 欧服华人军团、新人招募、舰队战绩等查询的展示、点击与落地页。AI 引用按实际可见的来源链接与时间单独记录。文件可访问、站点已验证、地图已接收、网页被收录与 AI 引用是不同结果。

## 发布与回退

公开路径清单在 [public-paths.ts](../../web/src/lib/public-paths.ts)。每个目录的 `index.html`、地图和摘要由[预渲染脚本](../../web/tooling/build-public-home.mjs)从同一份清单生成。仅[网关模板](../../deploy/edge-https.conf)的根路径及明确列出的目录可以索引。保留其他路径的应用壳与 noindex 头，保留鉴权。不要把整个网站改成 Allow。

首次发布前备份现行站点配置，确认仅更新本次公开位置。检查 OpenResty 语法、同步切换静态包并平滑重载。验证根路径、带斜杠的路径、无斜杠跳转、旧静态资源、认证入口和后端就绪。回退到仅有单页的旧版本时，恢复原配置和原静态包，重新检查配置并平滑重载。
