# 参与开发

欢迎提交 Pull Request：修问题、加功能、补主题、改文档都可以。这份说明讲怎么把环境跑起来、PR 要满足什么、哪些地方不要动。功能细节见 [docs/features.md](docs/features.md)，部署和配置见 [README](README.md)。

## 提交 PR 的流程

1. Fork 本仓库，从 `main` 拉一个分支（例如 `fix/traffic-unit`、`feat/xxx-theme`）。
2. 改代码，在浏览器里实际看过效果（见下面「本地运行」）。
3. 依次跑通三项检查：

   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

4. 提交并推到自己的 fork，向本仓库的 `main` 开 PR，按模板写清楚改了什么、怎么验证的；界面改动请附截图。
5. PR 上会自动跑同样的三项检查（第一次贡献的账号需要维护者点一下批准才会开始跑）。

合并后由维护者部署到线上，PR 里不需要、也不要自己部署。

较大的改动（新主题、改数据流、动 Worker 接口）建议先开 issue 说一下想法，免得做完了方向不合适。

## 本地运行

需要 Node.js 22。

```bash
npm ci
cp .dev.vars.example .dev.vars   # 填上主控地址和探针密钥，这个文件不会被提交
npx wrangler dev                 # 终端 1：本地 Worker，8787 端口
npm run dev                      # 终端 2：Vite，http://localhost:5173，/api 转发到 8787
```

手头没有主控时，可以用虚拟数据渲染截图来看效果：`npm run screenshots -- meridian-light`（名称见 `scripts/screenshots/capture.mjs`，不带名称是全部；需要本机 Chrome，数据在 `scripts/screenshots/demo-data.mjs`）。

**只读主控，不要对主控做任何写操作。**

## PR 要满足的要求

- **一个 PR 只做一件事**，标题和内容对得上；不相关的改动分开提。
- **提交说明**用英文 [Conventional Commits](https://www.conventionalcommits.org/)（`feat:`、`fix:`、`style:`、`docs:` 等）。
- **文档和代码注释**用简体中文。
- **看过效果**：界面改动要覆盖相关主题的深色和浅色，以及桌面和手机两种宽度。
- **新功能写进文档**：细节写到 `docs/features.md`，README 保持精简，只在需要时加一行或改表格。

### 测试

- 用 Node 自带的测试运行器（`node --test`），不用 Vitest / Jest。
- 新建的测试文件要手动加进 `package.json` 的 `test` 脚本，否则不会被运行。
- 被测模块的相对导入写 `.ts` 扩展名；测试名用中文描述行为。
- 业务计算放在 `*-model.ts` 这类纯函数模块里并带测试，组件只管怎么画。

### 模块边界

- 主题和详情页只引用公共模块，不从 `App.tsx` 或 `PremiumProbePage.tsx` 反向导入，也不能有循环依赖（`src/shared-modules.test.mjs` 会检查）。
- recharts 通过 `src/deferred.tsx` 懒加载，不要在首屏模块里静态导入。

### 样式和性能

- 转发链等共用视图的颜色走 CSS 变量，在 `src/probe-history.css` 里按主题映射，不要写死颜色；浅色配色下单独看一下文字对比度。
- 新主题的类名加自己的前缀，样式嵌在 `:root.theme-<名字>` 之下，不要影响其他主题。
- 无限循环的 CSS 动画只动 `transform` 和 `opacity`；做不到的画到画布上。持续在动的元素不要带 `filter: blur()`。
- 卡片列表用 `src/LazyCard.tsx` 按需渲染，卡片高度变了要同步调占位高度。

### 数据口径

流量进制、负载换算、回程线路、延迟组、转发链状态等都有统一的函数（`traffic-display.ts`、`server-format.ts`、`return-routes.ts`、`ping-groups.ts`、`forward-model.ts`），新代码请直接用，不要在主题里各算各的。

## 请不要改

- **`.github/workflows/`**：下游 fork 靠它自动同步，工作流文件一变，各家的自动同步会失败。确实要改请先开 issue。
- **`LICENSE`** 和各主题目录下的 `NOTICE.md` 里已有的来源声明。
- **主控的数据口径、计费口径**：探针只展示主控给的数据，不自行修正。
- **密钥**：不要把主控地址、探针密钥、Cloudflare 凭据写进代码、提交记录或 PR 描述；`.dev.vars` 已被忽略。

## 引入别人的代码或设计

移植或参考其他开源项目时：

- 先确认对方的许可证和本项目的许可证兼容。不兼容的（例如 AGPL）只能照截图和文档自己重写，不能复制代码、样式、图片或数据。
- 在对应目录的 `NOTICE.md` 里写明来源、版本和许可证，保留对方要求的版权声明。

## 许可证

本项目采用 [Miaomiaowu X Source Available License v1.0](LICENSE)。按许可证第 10 条，除非另有约定，你提交的贡献同样以这份许可证授权，版权持有人保留将贡献的代码以其他条款再授权的权利。提交 PR 即表示你同意这一点，并确认提交的内容是你有权贡献的。

本仓库是非官方 fork，和妙妙屋 X 官方没有关联。属于上游 [mmwx-group/mmwx-probe](https://github.com/mmwx-group/mmwx-probe) 本身的问题，请到上游反馈。
