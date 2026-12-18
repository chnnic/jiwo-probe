# 上游同步记录

上游是 [mmwx-group/mmwx-probe](https://github.com/mmwx-group/mmwx-probe)。本 fork 只逐项移植、不整体合并；每个上游提交移植了什么、为什么跳过都记在这里，按时间从旧到新。文中「见某某一节」指的是 [features.md](features.md) 里的同名小节。

查看上次同步点之后的新提交：

```bash
git fetch official
git log --oneline 6b94eed..official/main
```

## 记录

本 fork 的功能基线已提升到上游 `e6f3a11`（2026-09-11）。`ab9233d` 至 `e6f3a11` 的外置探针 Passkey 登录、Premium 续费时间轴点击、移动端双行顶栏和白金三视图对比度修复已按本 fork 架构移植；Passkey Worker 只放行两条固定 POST 鉴权路径，不携带只读 `PROBE_TOKEN`。

2026-10-03 继续跟进上游 10-01 的提交：`d26cf7b` 已移植（环上标签上限改为 `MAX_ORBIT_LABELS`，按最小间隔计算，Premium「地区状态」列出全部地区并在超高时滚动；拖动时标签平滑过渡，引线一直画到标签框；白金主题下引线和背面标签加深）；`a677a42` 的连接数折线悬停在本 fork 中已有竖线和提示框，这次补上 TCP/UDP 两个圆点；`343e258` 跳过：本 fork 卡片没有被裁切的悬停说明，并且有意保留「1000 GB」写法；`6834eb6` 跳过：`RegionGlobe` 已统一复用 Premium 地球组件。

2026-10-06 移植 `c6839d2`（主控 #1136 选路段）：Premium 转发页的探测详情与组延迟详情改为并列各条路、入口成员标出走的路、服务器显示丢包，并为白金配色补上深色文字与暗金；各主题共用的转发链视图此前已按同一接口实现，这次补上「按顺序故障转移」「按权重分流」两种策略名。

2026-10-09 移植 `4cf4ae7`（转发链数据补充）：按其类型注释修正 24 小时状态条编码（`d` 降级、`b` 中断，此前本 fork 把 `d` 当成中断），可用率与抖动兼容 `null`；固定纵轴按横向滚动条高度让位，修复刻度重影（#973）；CPU / 内存之外补上硬盘使用率历史（Lumina 卡片、服务器详情、Lite 详情），Premium 详情抽屉新增「资源使用率」分区，复用本地 `SystemTrendChart` 按 CPU / 内存 / 硬盘切换，未照搬上游的三线迷你折线；Worker 代理接口加来源校验，只放行本站页面（同源 `Origin`、`Sec-Fetch-Site: same-origin` 或本站 `Referer`），其余返回 404，并放在读边缘缓存之前。上游没有使用 `speed_up` / `speed_down`，本 fork 的链级网速保留。

2026-10-23 移植 `989b8e7`（同步主控内置探针改版）：经典主题顶部改为指标格（本 fork 把资产总揽并进来成为第 7 格，原「节点情况」「网络情况」折叠卡片删除），工具条加告警筛选、排序、按地区分组、紧凑模式并在宽屏吸顶，卡片压紧并加核心 / 已用总量小字、健康标记、超 90% 描红，离线卡片显示规格与最后在线时间（`last_seen`），汇总与排序逻辑放在 `src/probe-overview.ts`；流量相关判断沿用卡片现有的 `traffic_used` 口径。地区分布继续和多维榜单同排、不放到指标右侧；经典主题的地球改用上游同款 `RegionGlobe`（`globe-arcs` 弧线 + `globe-labels` 亮点旁旗帜与台数，本地文件名 `ProbeRegionGlobe.tsx`），Emerald 等仍用 Premium 地球。顶部指标随后照主控内置探针页（比上游仓库这次更新的版本更丰富）重做为 7 格，原「平均占用」格去掉，剩余价值移到「续费」格的悬停说明；Premium 亮色下额度排行 / 成本排行 / 续费时间轴名称加深，本 fork 白金配色已更深（`#5f5244`），跳过。

2026-10-29 跟进上游 10-28 的三个提交：`20253a2`（主控内置探针压高改版：汇总一张卡六格、地球缩成右侧小方框、卡片网速 / 连接数 / 开机以来三小格、探测点每行「名称 · 延迟 · 丢包」接两条块状条、筛选条分段组）本 fork 此前已照主控 v0.6.1-beta.3 探针页自行实现，跳过；`7de5973` 移植列数算法（`kpiColumns`，按卡宽算列数、各行均分，实时网速、额度格不再占两列，额度格窄时折行）；`c6e474e` 移植汇总格右栏（文字栏只占所需宽度、小图占其余宽度；连接数 TCP / UDP 折线、额度每台用量柱、续费最近到期三台），连接数曲线并入本地 `connectionTotals`，最近到期复用本地 `expiryTimestamp`（跳过永久续费，天数和卡片一样向上取整），额度柱的黄 / 红阈值沿用本地 70% / 90%。

2026-10-30 跟进上游 10-29 的 13 个提交：`fbd8c3d` 移植地区小卡只放地球（放大到 150px 居中），文字栏去掉 70% 上限；`21cf20b`、`eaffa92`、`e2459f9`、`b0169fa` 移植 `FitText`（实时网速与峰值一行放不下时缩字号，最小 10px / 9px，仍放不下再藏「峰值」，观察格子本身并合到下一帧），手机两列时网速格独占一行（本 fork 按汇总卡实际宽度判断，不按屏宽）；`a73c0b8` 去掉额度格每台用量柱及 `quotaPerServer`；`acba781` 手动选的国旗优先于按 IP 自动识别的 `region_country`，新增 `probeRegion`，经典地球、Premium、Glassmorphism、Emerald、哪吒、LuminaPlus 地区筛选（统一成国家代码，旗帜与代码不再拆成两组）、岚的国家代码一并改顺序；`8ec8953` 卡片网格统一 `auto-fill`，筛选后只剩一两台不再拉满整行。跳过：`53e12ab` 本 fork Premium「按服务器 / 转发链」切换已复用视图切换的金色渐变样式；`057f0fd` Premium 卡片上下行本地已有；`af331b3` 工具条分段按钮与统一高度本地已有，手机网速折线由容器查询自动显示；`31de747` 本 fork 紧凑模式一直保留连接数与开机以来；`da4eb5e` 本 fork 手机端回程已是横排小字，没有竖排问题。

2026-11-04 跟进上游 10-31 至 11-03 的提交：`d9eb9fb` 移植「天真」主题（`theme-sweet`，仅 CSS 与 `public/sweet-flower.svg`），选择器按本 fork 的经典界面改写（指标卡 `.kpi-panel`、工具条 `.filters`、搜索框 `.server-search`、地区下拉 `.region-trigger`、延迟组 `.card-ping-probe`、解锁分类 `.probe-unlock-tabs`），并补上主题选择器、岚的全局主题切换、`sweet-light` / `sweet-dark` 后缀、连接数折线与解锁面板配色、自定义背景默认名单、README 截图；`c666d2c`（卡片延迟表头两列网格）本 fork 延迟区是 `CardPingGroups` 的「名称 · 延迟 · 丢包」一行，没有该对齐问题，跳过；`a37a799`（回程奖牌 Lottie 进视口才挂载、按 30 帧渲染）本 fork 的 `RouteAnimation` 已只在屏幕内播放且卡片本身懒渲染，跳过；`7d7dd7a`（列表模式改版为与内置探针同形）本 fork 表格视图结构不同，暂不移植；`48e14d0`（nanoid CVE-2026-67213）本 fork 锁定的 nanoid 3.3.19 不在受影响范围、`npm audit` 无此项，跳过。同日移植 `cfb69ea`：上游新增「液态玻璃」（`theme-glass`）与「Meow」（`theme-meow`）两套纯 CSS 主题。上游此前没有 glass 样式，本 fork 自制的磨砂玻璃与之同名，主控选「液态玻璃」时访客看到的其实是本地那套；经确认改为采用上游液态玻璃并删除本地磨砂玻璃，Meow 按天真的方式注册；两套的选择器都按本 fork 的经典界面改写（指标卡、榜单、紧凑卡、详情页、搜索框、地区下拉、延迟目标下拉、主题面板），并补上 `glass-light` / `glass-dark`、`meow-light` / `meow-dark` 后缀、连接数折线与解锁面板配色、自定义背景默认名单、README 截图。上游顺带补的 `--foreground` 定义本 fork 早已有，跳过。

2026-10-08 补记 09-20 至 09-28 之间未登记的上游提交：`efccc8e`、`35f9cb1`（三网延迟分电信 / 联通 / 移动三行及色块条）当时有意不兼容、跳过，2026-11-10 改为接入主控下发的 `tri_isp`：主控开启时卡片延迟组优先用它的三个代表点，没开或该服务器没有任何代表点时用 Cloudflare 变量（复用本地 `CardPingGroups`，未照搬上游的三行实现，Premium / Ran 不变）；`9f6c90f` 的地球环上标签布局已随 `d26cf7b` 吸收，其中的三网部分同样跳过；`ca2b0f2`、`bf6e663`、`2ba3335` 的解锁检测（卡片徽标、流媒体 / AI / 其他分类面板、信息类服务只显示地区）已由本地 `unlocks.ts`、`ServerCapabilities.tsx` 实现；`8bee333`、`0b7f9ca` 的 TCP/UDP 连接数、连接数折线、按数据保存天数看多天曲线和永久续费本地已有；`ce5b7c3` 由全局网速单位 `PROBE_NETWORK_SPEED_UNIT` 统一换算覆盖；`e7168e3`、`7d8d8ef` 的 Premium 亮色对比度与筛选栏由本地白金配色规则覆盖（本地没有上游的 `traffic-accounting` 区块）。同日补上 `f6fc04b` 引入、本 fork 漏掉的 `/api/forward` Worker 路由，未知 `/api/*` 改为返回 404。此前 `d706d7e`、`31f7a4b`、`bd651cb`、`f6fc04b` 的转发链网络状况能力也已移植：优先读取 WS `payload.forward`、HTTP 兜底、按服务器/转发链固定位置切换、浅色主题与布局抖动修复、按组切换的每日流量堆叠柱状图。`6221dd1` 的原始上下行趋势、计费口径工具、`traffic_stats_mode` 修正、服务器旗标和动态地区图同样已吸收；与本地九套主题、Ran/Premium 定制大面积冲突的结构性重构不会直接覆盖，而是逐项移植功能，避免界面回退。更早吸收：`8d82a8b` 移除登录；`ce624cf` twemoji 本地化（public/twemoji/ ~3650 个本地 SVG，零外部依赖）；`3ed41ca` Premium 黑金 PRO 主题；`be3d03c`（表格网速列纵向 + ping-pair 单列）经评估与 fork 三视图布局不兼容，跳过；`5ce90c0` 探针表格优化（表格流量列增强）；基线 `2dc05b3`（2026-08-10）。后续本地迭代：ProbeHub 全局连接聚合、流量计费口径 drawer、趋势弹窗三线切换与手机端免滚动撑满、卡片单向计费修正、白金水印等。上游有更新时逐项移植、不整体合并（`src/styles.css`、`src/types.ts`、`src/use-probe.ts`、`src/PremiumProbePage.tsx` 有大量本地定制），流程见 `AGENTS.md`： `47ae510`、`ec038af`、`e1a487d`（服务商 logo，2026-11-18 移植；`e1a487d` 是浅色配色去掉白底、深色配色仍垫白底，上游只认 `:root.dark`，本 fork 另外覆盖黑金、Premium 黑金、Glassmorphism 与 Emerald 各自的深色开关）：主控 v0.6.3 起下发 `provider_logo`，Worker 新增只读路由 `/api/provider-logo/{文件名}` 转发主控缓存的图片（不带探针密钥，只认带哈希的 PNG 文件名，长期缓存）；上游只做了经典卡片、列表和 Premium 卡片，本 fork 另外加到 Lumina、迷你卡片、LuminaPlus（服务商标签内）、Lite、Emerald、Glassmorphism 的卡片和两个详情页，哪吒与 Ran 不显示服务商，未加。

`434e33d`（2026-11-19 移植）：深色配色不再垫白底，改为透明显示，黑 / 深色 logo 反色（`invert(1) hue-rotate(180deg)`），判断方法与门槛同上游；上游另开一张图来量，本 fork 直接在卡片里那张图加载完时量（`src/provider-logo-dark.ts`，共用一块 32px 画布、按地址缓存），反色规则同样覆盖黑金、Premium 黑金、Glassmorphism 与 Emerald 的深色开关。`309a4cf`（Windows 国旗字体，2026-11-19 评估）：本 fork 已在 `6391dbb` 自行实现，只补移植「原生 `select` / `option` 继承页面字体」这一条；上游对所有系统注册该字体，本 fork 保持只在 Windows 的 Chrome / Edge 注册，其它系统继续用系统自带国旗。`6b6798c` 是合并提交，无新增内容，跳过。

`335c65b`（液态玻璃主题手机端工具条的玻璃底铺满整页、盖住顶部汇总，2026-11-20 评估）：本 fork 的液态玻璃样式里已有同一条修复（≤1023px 给 `.probe-toolbar` 补 `position: relative`），无需改动，跳过。

`888245c`（新增「素墨」主题 `theme-mono`，2026-11-22 移植）：上游只加了一段 CSS；本 fork 把选择器按经典界面改写（指标卡 `.kpi-panel` / `.kpi-cell`、榜单、紧凑卡、详情页、搜索框 `.server-search`、地区下拉、延迟目标下拉、手机顶栏），并补上主题选择器、岚的全局主题切换、`mono-light` / `mono-dark` 后缀、连接数折线与解锁面板配色、自定义背景默认名单、README 截图。

`a8726a6`（列表模式延迟格开了三网后名称被截成「浙江…」，2026-12-09 评估）：改的是上游列表里逐行的 `.table-ping-line`（`7d7dd7a` 的列表改版），本 fork 没有移植那次改版，列表的延迟格只显示一组平均延迟与丢包、不逐行列出探测点名称，没有这个截断问题，跳过。

`86a2323`、`7053440`、`22b0ecf`（流量进制，主控 #2092，2026-12-12 移植）：主控按服务器下发 `traffic_unit`，设成十进制的服务器流量按 1000 进位（此前一律按 1024，750 GB 限额会显示成 698 GB），明确设成二进制的标 KiB / MiB / GiB；多台合计全部是十进制才按 1000，混着的仍按 1024、标 GB，额度汇总只看设了限额的服务器。上游只改了经典界面和 Premium；本 fork 把进制放进公共的 `bytes()`（`src/server-format.ts`）和 `trafficBase` / `sharedTrafficUnit` / `quotaTrafficUnit`（`src/traffic-display.ts`），十一套主题的卡片、列表、详情、流量弹窗、每日流量图、榜单与排行都按各台的进制显示，Ran 经 `formatBytes` 的第三个参数接入；「每月每 TB」单价对十进制服务器按 1000⁴ 字节算。内存、硬盘、网速和转发链流量（主控直接给 GB 数）不受影响。

`007c275`（三网回程显示 IPv6 结果，主控 v0.6.6-beta.9，2026-12-14 移植）：公开接口新增 `return_routes_v6`。上游只改了经典界面和 Premium；本 fork 把 IPv4 / IPv6 合并、线路名和精品线路判断放进公共的 `src/return-routes.ts`，十一套主题的卡片与详情都接入（见上面「IPv6 回程」一节）。同一版主控日志里内置探针去掉了连接数提示中的「代理用户」字样（#1699），本 fork 各主题的连接数提示、榜单和趋势图说明同步去掉这句，只保留 TCP / UDP 的统计口径。主控这版的「流量用完自动停转发」日志里只提到管理端的转发链总览带 `traffic_hold`；2026-12-14 在 beta.9 上读公开转发链接口没有看到新字段（当时没有服务器处于停机状态），探针暂不改。

`6b3b464`、`0bdfb7d`、`d09c751`、`afb449a`、`7e5f608`、`81ceaac`、`ff2565b`、`7454b27`（新增「喵星工坊」主题 `pixel-room` 及其后续修复，主控 v0.6.6-beta.10～beta.12，2026-12-16 移植）：上游的 `src/pixel/` 和 8 张橘猫图片整体移入，作为第十二套主题、单独分包；新增依赖 `tailwindcss`、`@tailwindcss/vite`、`clsx`、`tailwind-merge`（版本与上游一致）。上游这套主题依赖的公共模块（`probe-overview` 的 `latencySummary` / `monthlyCost` / `quotaSummary`、`probe-health`、`unlock-services`、`resource-history`、`ConnSparkline`）本 fork 没有或口径不同，改为 `src/pixel/` 里的适配层接到本 fork 的公共模块上；三网回程、网速单位、流量进制、转发链趋势与未探测判断、系统负载都按本 fork 的口径改写，并加了主题菜单、`block_login`、手机顶栏收窄（见上面「喵星工坊」一节）。上游的 6 个 `*.test.ts` 改写成本仓库的 `*.test.mjs` 并接进 `npm test`，另补适配层的测试。同批顺带的公共改动：`PasskeyLogin` 的 `label` 参数、类型里的 `in_docker` / `show_price` 已移植；`monthlyCost` 不计价格不大于 0 的服务器——本 fork 的 Premium 月均成本是逐台相加，0 元不影响合计，只在喵星工坊的适配层里照做；`afb449a` / `ff2565b` 把健康分从 Premium 抽到 `probe-health.ts`，本 fork 早已有公共的 `server-health.ts`，跳过；`five_year` 续费周期本 fork 已支持。滚轮缩放里的 `preventDefault` 在 React 的被动监听里不生效、每次滚动报一条错误，本 fork 去掉了。

`e31f72f`（三网回程有 IPv6 结果时卡片改成 v4 / v6 双行框，2026-12-16 评估）：本 fork 2026-12-14 已定为「同线合并 + 4·6 角标」的写法（见「IPv6 回程」一节），不改，跳过。

`6ec7c6e`、`1cd25bb`、`c0b2405`、`090a006`（静态资源缓存头、`npm test` 接进 CI、服务商 logo 只缓存成功响应、WebSocket 正常时不重复轮询）：是本 fork 提给上游的 PR #4，这些能力本 fork 原本就有，跳过。

`179bc6e`、`dda86c9` 是合并提交，无新增内容，跳过。

2026-12-17 核对：上游 `main` 仍停在 `7454b27`，没有新提交（分支 `codex/pixel-patrol` 停在 `81ceaac`，已在 `main` 里）。主控最新是 v0.6.6-beta.13（2026-12-16 发布），beta.10～beta.13 的更新日志里和探针有关的三项：「喵星工坊」主题与明细抽屉（已移植，见上）、三网回程 IPv6 双行框（`e31f72f`，已跳过，见上）、探针设置的「Ping 检测频率」（公开接口字段不变，探针无需适配，见「首页卡片的多组延迟 / 丢包」一节）；其余是面板、通知、订阅和转发管理的改动，公开探针接口的字段没有变化。

同日稍后上游新增 `6b94eed`（对应主控 v0.6.6-beta.14「探针可按服务器隐藏三网回程」，公开接口新增 `return_route_hidden`）：已移植，Premium 详情抽屉对这些服务器不画「三网回程」一节；本 fork 另外把同一个判断（`returnRoutesHidden`）用到 LuminaPlus、Emerald 卡片，喵星工坊明细抽屉和 Lite / 哪吒详情的「回程」页，见「IPv6 回程」一节。

2026-12-19 核对：上游 `main` 仍停在 `6b94eed`，没有新提交。
