# 子午线主题的来源说明

这套主题（主题名 `meridian`）的版式和观感参考了 [Meridian](https://github.com/Dokoyamo-Lisa/Meridian)（Rosélune 服务器监控面板）的公开状态页：

- 浅色外观参考它的 **Romance**（玫瑰色、衬线标题、斜体数字）；
- 深色外观参考它的 **Umbrella**（黑底白字、一种信号红、顶部警示条、全大写标题）；
- 总览页的分栏（状态 / 资源 / 位置 / 服务器 / 吞吐 / 事件）、右侧滑出的服务器详情、半调网点的地球都是照它的样子做的。

## 为什么是参考而不是移植

Meridian 以 **AGPL-3.0** 发布，本项目是 **MSAL-1.0**（非商用，修改版必须沿用 MSAL）。两份许可证不兼容，AGPL 的代码不能并入本项目。所以：

- **没有使用 Meridian 的任何源代码、样式表、图片、字体或地图数据**，也没有照着它的源码改写；
- 这里的 TypeScript 和 CSS 都是本项目按公开截图和使用文档重新写的，配色从截图取样；
- 数据来自妙妙屋 X 主控，口径和本项目其他主题一致，和 Meridian 的后端无关。

界面设计的灵感属于 Meridian 的作者，页脚保留了「界面参考 Meridian」的说明，请不要去掉。如果你想要原版的全部功能，请直接使用 Meridian。

## 地图数据

地球的陆地点阵和海岸线（`globe-data.bin`）由 `scripts/meridian/build-globe-data.mjs` 从依赖包 `world-atlas` 的 `land-50m.json` 生成，源数据是 [Natural Earth](https://www.naturalearthdata.com/) 1:50m，属于公有领域。国家和地区的标记位置用的是深空星海主题的同一份表。
