# Jiwo Probe（鸡窝状态站）

妙妙屋 X（MiaoMiaoWuX）主控的独立服务器探针，[mmwx-probe](https://github.com/mmwx-group/mmwx-probe) 的**非官方 fork**。它是部署在你自己 Cloudflare 账号里的网页，从主控读取数据后展示，服务器上不用另装东西。

- **二十套主题**，访客可以自己选，也可以在主控后台填主题名让全站跟随。
- **转发链**：状态汇总、拓扑、选路、逐台延迟矩阵、24 小时可用率、7 天流量。
- **服务器数据**：多组延迟 / 丢包（含 IPv6）、三网回程（含 IPv6）、解锁检测、TCP / UDP 连接数、多天历史曲线、多维榜单、续费与剩余价值。
- **对主控友好**：所有访客共用一个采集器（ProbeHub），主控只承受一份定时快照请求；实时推送只发变化的字段。
- **打开快**：图表和各主题按需加载，回访先显示上次的数据，手机宽度都做过适配。

每项功能的细节见 [docs/features.md](docs/features.md)。

## 界面预览

> 截图用的都是**虚拟演示数据**（服务器名、服务商、价格均为虚构），由 `npm run screenshots` 生成。点图片看原图。

| Premium · 黑金 | LuminaPlus · 浅色 |
|---|---|
| [<img src="docs/screenshots/premium.png" alt="Premium 黑金" width="100%">](docs/screenshots/premium.png) | [<img src="docs/screenshots/luminaplus-light.png" alt="LuminaPlus 浅色" width="100%">](docs/screenshots/luminaplus-light.png) |
| **子午线 · 浅色** | **子午线 · 深色** |
| [<img src="docs/screenshots/meridian-light.png" alt="子午线浅色" width="100%">](docs/screenshots/meridian-light.png) | [<img src="docs/screenshots/meridian-dark.png" alt="子午线深色" width="100%">](docs/screenshots/meridian-dark.png) |
| **StarTide 星澜 · 子午线** | **StarTide 星澜 · 2027 新春** |
| [<img src="docs/screenshots/startide-light.png" alt="星澜子午线浅色监控大屏" width="100%">](docs/screenshots/startide-light.png) | [<img src="docs/screenshots/startide-dark.png" alt="星澜新春绛夜监控大屏" width="100%">](docs/screenshots/startide-dark.png) |
| **深空星海 · 深色** | **喵星工坊** |
| [<img src="docs/screenshots/cosmos.png" alt="深空星海深色" width="100%">](docs/screenshots/cosmos.png) | [<img src="docs/screenshots/pixel-room.png" alt="喵星工坊" width="100%">](docs/screenshots/pixel-room.png) |
| **Pane · 深色** | **岚 · Ran** |
| [<img src="docs/screenshots/pane-dark.png" alt="Pane 深色" width="100%">](docs/screenshots/pane-dark.png) | [<img src="docs/screenshots/ran.png" alt="Ran" width="100%">](docs/screenshots/ran.png) |

<details>
<summary>其余主题和配色的截图</summary>

| LuminaPlus · 炭黑 | LuminaPlus · Paper |
|---|---|
| [<img src="docs/screenshots/luminaplus-dark.png" alt="LuminaPlus 炭黑" width="100%">](docs/screenshots/luminaplus-dark.png) | [<img src="docs/screenshots/luminaplus-paper.png" alt="LuminaPlus Paper" width="100%">](docs/screenshots/luminaplus-paper.png) |
| **Premium · 白金** | **Lite · 浅色** |
| [<img src="docs/screenshots/premium-platinum.png" alt="Premium 白金" width="100%">](docs/screenshots/premium-platinum.png) | [<img src="docs/screenshots/lite.png" alt="Lite 浅色" width="100%">](docs/screenshots/lite.png) |
| **Lumina** | **Glassmorphism** |
| [<img src="docs/screenshots/lumina.png" alt="Lumina" width="100%">](docs/screenshots/lumina.png) | [<img src="docs/screenshots/glassmorphism.png" alt="Glassmorphism" width="100%">](docs/screenshots/glassmorphism.png) |
| **Emerald** | **深空星海 · 浅色** |
| [<img src="docs/screenshots/emerald.png" alt="Emerald" width="100%">](docs/screenshots/emerald.png) | [<img src="docs/screenshots/cosmos-light.png" alt="深空星海浅色" width="100%">](docs/screenshots/cosmos-light.png) |
| **哪吒 · 浅色** | **哪吒 · 深色** |
| [<img src="docs/screenshots/nezha-light.png" alt="哪吒浅色" width="100%">](docs/screenshots/nezha-light.png) | [<img src="docs/screenshots/nezha-dark.png" alt="哪吒深色" width="100%">](docs/screenshots/nezha-dark.png) |
| **Pane · 浅色** | **经典 · 扁平（浅色）** |
| [<img src="docs/screenshots/pane-light.png" alt="Pane 浅色" width="100%">](docs/screenshots/pane-light.png) | [<img src="docs/screenshots/flat.png" alt="经典扁平主题" width="100%">](docs/screenshots/flat.png) |
| **天真 · 浅色** | **天真 · 星空糖果** |
| [<img src="docs/screenshots/sweet-light.png" alt="天真浅色" width="100%">](docs/screenshots/sweet-light.png) | [<img src="docs/screenshots/sweet-dark.png" alt="天真深色" width="100%">](docs/screenshots/sweet-dark.png) |
| **液态玻璃 · 浅色** | **液态玻璃 · 深色** |
| [<img src="docs/screenshots/glass-light.png" alt="液态玻璃浅色" width="100%">](docs/screenshots/glass-light.png) | [<img src="docs/screenshots/glass-dark.png" alt="液态玻璃深色" width="100%">](docs/screenshots/glass-dark.png) |
| **Meow · 浅色** | **Meow · 深色** |
| [<img src="docs/screenshots/meow-light.png" alt="Meow 浅色" width="100%">](docs/screenshots/meow-light.png) | [<img src="docs/screenshots/meow-dark.png" alt="Meow 深色" width="100%">](docs/screenshots/meow-dark.png) |
| **素墨 · 浅色** | **素墨 · 深色** |
| [<img src="docs/screenshots/mono-light.png" alt="素墨浅色" width="100%">](docs/screenshots/mono-light.png) | [<img src="docs/screenshots/mono-dark.png" alt="素墨深色" width="100%">](docs/screenshots/mono-dark.png) |
| **手机端 · LuminaPlus Paper** | **手机端 · StarTide 服务器** |
| <p align="center"><a href="docs/screenshots/mobile-luminaplus.png"><img src="docs/screenshots/mobile-luminaplus.png" alt="手机端 LuminaPlus Paper" width="220"></a></p> | <p align="center"><a href="docs/screenshots/mobile-startide.png"><img src="docs/screenshots/mobile-startide.png" alt="星澜手机端服务器卡片" width="220"></a></p> |

</details>

## 快速安装

全程在网页上操作，不用本地装 Node.js，大约十分钟。

1. **准备账号**：能用 HTTPS 访问的妙妙屋 X 主控（版本要支持「独立探针访问密钥」），Cloudflare 账号（免费版即可），GitHub 账号。
2. **在主控里生成密钥**：主控「系统设置 → 探针」启用探针，勾选要展示的服务器和指标，点「生成独立探针访问密钥」并**马上保存**，密钥只显示一次。
3. **Fork 本仓库**：在本页右上角点 **Fork**，复制到自己账号下。
4. **在 Cloudflare 导入并部署**：
   - **Workers & Pages → Create application → Import a repository**，选你自己 fork 出来的仓库。不要用「Deploy with Workers」一键部署：它生成的复制仓库不带 `.github/`，以后跟不上更新。
   - 构建设置：

     | 项目 | 值 |
     | --- | --- |
     | Project name | `mmwx-probe`（必须和 `wrangler.jsonc` 的 `name` 一致） |
     | Production branch | `main` |
     | Build command | `npm run build` |
     | Deploy command | `./scripts/deploy.sh` |
     | Preview command | `npx wrangler versions upload`（必填，预览构建关着时不会运行） |
     | Root directory | 留空 |

   - 首次部署会自动建好两项，值都是 `待填写`。到 Worker 的 **Settings → Variables and Secrets**（运行时变量，不是 Build Variables）改成真实值：
     - `MMWX_ORIGIN`：主控地址，如 `https://panel.example.com`，结尾不带 `/`。
     - `PROBE_TOKEN`：第 2 步的密钥。这一项已经是 Secret 类型，不要改成 Text。
   - 保存后再点一次 **Deploy**。后台如果提示「更新您的 Wrangler 配置」，直接关掉，不要照做，否则密钥会被写进公开仓库。
   - 打开 `xxx.workers.dev`，能看到服务器列表和实时数据就是装好了。
5. **收尾**：回主控开启「仅允许独立探针访问」（之后直接访问主控的探针接口会返回 `404`）；需要时在 Worker 的 **Settings → Domains & Routes** 绑定自己的域名。
6. **开启自动更新（建议）**：在 fork 仓库的 **Settings → Actions → General** 勾选 *Allow all actions and reusable workflows*，Workflow permissions 选 *Read and write permissions*。之后每天北京时间 11:23 自动同步本仓库并重新部署，细节见[自动更新](#自动更新)。

出错时先看[故障排查](#故障排查)。

## 主题

主题选择的优先级：**访客自己选的（记在浏览器里）> 主控下发 > 默认**。要让主控的设置生效，访客在主题菜单里选「跟随主控」。主控改了主题名，打开着的页面不用刷新就会跟着换。

在主控后台「主题设置」里填下表的名字（不分大小写）：

| 主题 | 主控填写 | 明暗与配色 |
| --- | --- | --- |
| 像素 / 扁平 / 动漫 | `pixel` / `flat` / `anime` | 经典界面，按北京时间自动明暗 |
| 液态玻璃 | `glass` | 自动明暗；`glass-light` / `glass-dark` 固定 |
| 天真 | `sweet` | 自动明暗；`sweet-light` / `sweet-dark` 固定 |
| Meow | `meow` | 自动明暗；`meow-light` / `meow-dark` 固定 |
| 素墨 | `mono` | 自动明暗；`mono-light` / `mono-dark` 固定 |
| Lumina | `lumina` | 浅 / 暗 / 黑金 / 白金四种；`lumina-gold` 黑金，`lumina-platinum` 白金 |
| LuminaPlus | `luminaplus` | 自动明暗；`luminaplus-light` / `luminaplus-dark` 固定。另有两套配色：`luminaplus-paper`（浅色，`luminaplus-paper-dark` 深色）、`luminaplus-mint`（自动明暗，加 `-light` / `-dark` 固定） |
| Premium | `premium` | 白天白金、夜间黑金；`premium-platinum`（或 `premium-light`）固定白金 |
| 岚 · Ran | `ran` | 配色变体：`ran-night`、`ran-mist`、`ran-ember`、`ran-sakura`、`ran-lavender`、`ran-tomcat`、`ran-teal`、`ran-midnight`、`ran-mint`、`ran-butter`、`ran-ji` |
| Glassmorphism | `glassmorphism` | 自动明暗；`glassmorphism-light` / `glassmorphism-dark` 固定 |
| Emerald | `emerald` | — |
| Lite | `lite` | 自动明暗；`lite-light` / `lite-dark` 固定 |
| 哪吒 | `nezha` | 跟随系统明暗；`nezha-light` / `nezha-dark` 固定 |
| Pane | `pane` | 跟随系统明暗；`pane-light` / `pane-dark` 固定 |
| 喵星工坊 | `pixel-room` | 只有深色一套 |
| 深空星海 | `cosmos` | 跟随系统明暗；`cosmos-light` / `cosmos-dark` 固定 |
| StarTide · 星澜 | `startide` | 监控大屏、[延迟、丢包双趋势卡片](docs/screenshots/startide-servers.png)和同样式的[转发链卡片](docs/screenshots/startide-forward.png)。默认子午线浅色，点叶子可切换到 [2027 新春 · 绛夜](docs/screenshots/startide-dark.png)。主控可用 `startide-2027` 默认显示新春 |
| 子午线 | `meridian` | 跟随系统明暗；`meridian-light`（玫瑰色）/ `meridian-dark`（黑红）固定 |
| 自定义 | 其他名字 | 经典界面加上 `theme-{名字}` 类，由站长自己写 CSS |

- 「自动明暗」指北京时间 06:00–18:00 浅色（Premium 为白金），其余时间深色（黑金）。
- 主题名只能用字母、数字、下划线、连字符，最长 64 个字符。
- 各主题的页面结构、数据口径和来源说明见 [docs/features.md](docs/features.md)。

## 配置

都是 Worker 的运行时变量，在 **Workers & Pages → 你的 Worker → Settings → Variables and Secrets** 里改（不是 Build Variables），保存并部署后刷新页面生效。除前两项外都有默认值，不填也能用；用 `./scripts/deploy.sh` 部署时缺的项会自动建出来，已经填的不会被覆盖。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MMWX_ORIGIN` | 必填 | 主控的 HTTPS 地址，不带路径和结尾的 `/` |
| `PROBE_TOKEN` | 必填（Secret） | 主控生成的独立探针访问密钥 |
| `PROBE_POLL_INTERVAL_SECONDS` | `3` | 从主控取快照的间隔（秒）；主控数据库压力大时改成 `5` |
| `PROBE_NETWORK_SPEED_UNIT` | `bits` | 网速单位，`bits`（Mbps）或 `bytes`（MB/s）；Ran 不跟随，流量、内存、硬盘不受影响 |
| `PROBE_SHOW_CONNECTION_CHART` | `true` | 首页卡片的 TCP / UDP 小折线，`false` 关闭；连接数数字和详情里的历史不受影响 |
| `PROBE_PING_GROUP_COUNT` | `3` | 首页卡片显示几组延迟 / 丢包，`1`～`3` |
| `PROBE_PING_DEFAULT_TARGETS` | `平均延迟，内地延迟，海外延迟` | 各组的默认目标，按顺序填目标的完整名称或 key，逗号分隔 |
| `PROBE_PING_INTL_TARGETS` | `intl-web-cloudflare,intl-web-google,intl-tg-dc5` | 默认目标在某台服务器上没有时，依次拿来补位的国际目标 |
| `PROBE_BACKGROUND_URL` | 空 | 自定义背景图的 HTTPS 地址，或 `public` 目录下以 `/` 开头的路径 |
| `PROBE_BACKGROUND_OVERLAY` | `0.32` | 背景遮罩强度 `0`～`0.95`，越高文字越清晰 |
| `PROBE_BACKGROUND_POSITION` | `center` | `center` / `top` / `bottom` / `left` / `right` |
| `PROBE_BACKGROUND_THEMES` | `pixel,flat,anime,glass,sweet,meow,mono,lumina,premium,ran,glassmorphism,emerald` | 背景图对哪些主题生效；Lite、哪吒要用的话自己加上 `lite`、`nezha` |

几点说明：

- **延迟组**：主控在探针设置里开了「延迟丢包探测点」时，卡片用主控选的探测点（1～6 个），上面三项 `PROBE_PING_*` 只在某台服务器一个探测点都没探时才用到。访客在卡片上手动选的目标始终优先。完整规则见 [多组延迟 / 丢包](docs/features.md#multi-ping-groups)。
- **背景图**：有背景图的主题页首会多一个开关，访客可以自己关掉。这些变量由公开接口下发，不要在里面填密钥。
- **其余开关在主控里**：隐藏服务器名称、价格、转发链、地区分布、健康分、登录入口，按服务器隐藏回程，延迟探测点和 Ping 频率，都跟随主控的探针设置，探针这边不用配。
- **Passkey 登录**：各主题页首都有入口。先在主控注册 Passkey，再把探针的完整地址（如 `https://tz.example.com`）加进主控的 `MMWX_WEBAUTHN_RELATED_ORIGINS` 并重启主控。探针只提供登录入口，不能注册。

## 工作方式

```text
多个浏览器 ──HTTPS/WS──> Cloudflare Worker ──> 全局 ProbeHub ──每 3 秒一次快照──> 妙妙屋 X 主控
                                      └──── 故障时自动直连回退 ────┘
```

`ProbeHub` 是一个 Cloudflare Durable Object，所有访客共用同一个实例：它每 3 秒向主控取一次快照，再把变化的部分推给所有打开着的页面，所以访客再多，主控也只承受一份请求。第一位访客进来时开始采集，最后一位离开 30 秒后停止；ProbeHub 出问题时请求自动改为直连主控。绑定已经写在 `wrangler.jsonc` 里，部署时自动创建，不用手动配置。

Worker 只转发下面这些固定路径，不接受访客指定上游地址，也只放行本站页面发来的请求（脚本直接调用要带本站的 `Referer`）：

| 路径 | 用途 |
| --- | --- |
| `/api/probe` | 服务器状态快照（ProbeHub 最新一帧，3 秒边缘缓存） |
| `/api/stream` | 实时 WebSocket |
| `/api/series` | 延迟、丢包和系统历史（1～5 分钟边缘缓存） |
| `/api/forward` | 转发链（WebSocket 没带转发数据时的兜底） |
| `/api/theme-config` | 背景、网速单位、延迟组这些显示用的配置，公开只读 |
| `/api/login/passkey/begin`、`/finish` | Passkey 登录，只允许 POST，不带 `PROBE_TOKEN` |

响应头 `X-Probe-Source: hub` 表示走的是 ProbeHub，`origin-fallback` 表示这一次回退成了直连。

## 自动更新

fork 自带 `sync-upstream.yml` 工作流：

- **自动**：每天北京时间 11:23 把本仓库的 `main` 合并到你的 fork 并推送，推送后 Cloudflare 自动构建部署。
- **手动**：fork 仓库 **Actions → Sync upstream → Run workflow**，或仓库首页的 **Sync fork → Update branch**。
- **前提**：按[快速安装](#快速安装)第 6 步打开 Actions 和读写权限（公共 fork 默认不跑定时任务）。
- 自己改过的文件和本仓库冲突时，工作流会停下来并列出冲突文件，需要手动处理。
- 本仓库改了工作流文件本身的那一次，自动同步推不上去（Actions 自带的令牌无权改 `.github/workflows/`），要在网页上点一次 **Sync fork → Update branch**。2026-12-02 之前 fork 的仓库如果同步时报 `Authentication failed`，也是点这一下。

## 命令行部署

不走 Cloudflare 网页构建时，需要 Node.js 22 和 npm 10 或更高版本：

```bash
git clone https://github.com/chnnic/jiwo-probe.git
cd jiwo-probe
npm ci
npx wrangler login
npm run deploy
```

首次部署会建好 `MMWX_ORIGIN` 和 `PROBE_TOKEN` 两项占位值，到 Cloudflare 后台填上真实值再部署一次；密钥也可以用 `npx wrangler secret put PROBE_TOKEN` 写入。

以后更新：`git pull && npm ci && npm run deploy`。带上 `PROBE_VERIFY_URL=https://你的探针域名` 时，脚本上传后会等到线上换成新版本才结束（最多 90 秒，否则报错）。

**轮换密钥**：先在主控生成新密钥，马上更新 `PROBE_TOKEN` 并重新部署；Worker 更新完成前探针可能短暂返回 `404`。主控只保存密钥的哈希，旧密钥找不回来。

## 本地开发

```bash
cp .dev.vars.example .dev.vars   # 填上主控地址和密钥，这个文件不会被提交
npx wrangler dev                 # 终端 1：本地 Worker，8787 端口
npm run dev                      # 终端 2：Vite，http://localhost:5173，/api 转发到 8787
```

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm test` | 业务计算与模块依赖的回归测试 |
| `npm run build` | 生成 `dist/` |
| `npm run deploy` | 构建并上传到 Cloudflare |
| `npm run screenshots` | 用虚拟数据重新生成 README 截图（需要本机 Chrome，可用 `CHROME_PATH` 指定） |
| `npm run route-badges` | 重新生成回程勋章的帧图（改了 Lottie 源文件才需要） |

代码结构：

```text
worker/index.ts   Worker：接口转发、ProbeHub
src/              页面。经典主题在 App.tsx，Premium 在 PremiumProbePage.tsx，
                  其余整页主题各占一个目录（luminaplus、mini、emerald、nezha、
                  pane、glassmorphism、pixel、cosmos、meridian、startide、ran）
src/*-model.ts 等  业务计算，都有对应的 *.test.mjs
scripts/          部署、截图和生成脚本
```

主题和详情页只引用公共模块，不从 `App.tsx` 或 `PremiumProbePage.tsx` 反向导入，也不能有循环依赖，`npm test` 会检查。

## 参与开发

欢迎提交 Pull Request。流程、代码约定和不要改动的地方见 [CONTRIBUTING.md](CONTRIBUTING.md)：从 `main` 拉分支，跑通 `npm run typecheck`、`npm test`、`npm run build` 后向本仓库的 `main` 开 PR，PR 上会自动跑同样的检查。

## 故障排查

- **页面提示「还没填好 `MMWX_ORIGIN` / `PROBE_TOKEN`」**（接口返回 `503 Probe setup incomplete`）：这两项没建、还是 `待填写`，或者主控地址没写 `https://`。改好后重新部署。
- **原本正常，同步更新后变成上面的提示，后台 `MMWX_ORIGIN` 也成了 `待填写`**：2026-11-03 的部署脚本有个问题，Worker 名不是 `mmwx-probe` 的站点会被当成全新安装。先同步到最新代码（已修复），再到 Worker 的 **Deployments** 回滚到出问题之前的版本，或者重新填写两项（`PROBE_TOKEN` 要在主控新建一个）。
- **接口返回 `404`**：`PROBE_TOKEN` 和主控生成的密钥不一致，或者主控没启用探针。
- **页面上没有服务器**：到主控的探针设置里勾选要展示的服务器。
- **没有实时更新**：检查 Cloudflare 和主控前面的反向代理是否放行 WebSocket；连不上时页面会自动改用轮询。
- **主控数据库压力偏高**：把 `PROBE_POLL_INTERVAL_SECONDS` 设为 `5`。
- **Passkey 提示「本域名未被主控承认」**：把探针的完整 HTTPS 地址加进主控的 `MMWX_WEBAUTHN_RELATED_ORIGINS`，重启主控后再试。
- **想确认 ProbeHub 是否在工作**：看 `/api/probe` 的响应头 `X-Probe-Source`。

## 上游同步

本 fork 对上游 [mmwx-group/mmwx-probe](https://github.com/mmwx-group/mmwx-probe) 只逐项移植、不整体合并，保留自己的布局和功能，所以不等同于上游的某个版本。

- 已核对到上游 `6b94eed`（2026-12-19 核对，之后没有新提交）。
- 每个上游提交移植了什么、为什么跳过，记在 [docs/upstream-sync.md](docs/upstream-sync.md)。

## 许可证与来源

本项目采用 [Miaomiaowu X Source Available License v1.0](LICENSE)（官方许可证，未修改）：允许非商业使用、学习、修改和按许可证要求分发，商业使用需取得原作者授权。**本 fork 非官方发布，与妙妙屋 X 无任何关联或背书。**

几套主题参考或移植自其他开源项目，来源和许可证说明在各自目录下：[LuminaPlus](src/luminaplus/NOTICE.md)、[哪吒](src/nezha/NOTICE.md)、[Pane](src/pane/NOTICE.md)、[深空星海](src/cosmos/NOTICE.md)、[子午线](src/meridian/NOTICE.md)。
