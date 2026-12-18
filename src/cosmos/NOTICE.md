# Obsidian Cosmos (深空星海) theme

This theme is a port of **Obsidian Cosmos**, a theme for the DStatus server monitor:

- Source: [CarterLeo652/dstatus-theme-obsidian-cosmos](https://github.com/CarterLeo652/dstatus-theme-obsidian-cosmos)
- Revision ported: `724f4eb` (2026-12-18)
- License: MIT, Copyright (c) 2026 Colex (full text below)

## What was taken from the source

Copied with their imports repointed (each file carries a header line naming the source):

- `CosmicWebGL.tsx` (WebGL starfield), `StarMapGlobe.tsx` (canvas globe), `InteractiveChart.tsx`,
  `ChartPoint.tsx`, `useChartPointer.ts`, `SlidingPillGroup.tsx`, `TitaniumSelect.tsx`,
  `spline.ts`, `popupPosition.ts`, `seriesPalette.ts`
- `card-network.css` (verbatim)
- `aura.css`: generated from the source's `src/styles/aura.css` by
  `scripts/cosmos/build-aura-css.mjs`, which scopes every selector to this theme
  (`:root.theme-cosmos` / `.aura-app`) and drops the rules and keyframes this port does not use.
  Do not edit it by hand; re-run the script.

Changes made to the copied components: the starfield schedules its 30 fps idle frames with a
timer plus one display-aligned frame request instead of requesting a frame on every display
refresh and discarding every other one, the starfield no longer follows the mouse (the source's
mouse parallax was removed), and the
globe's map outline is loaded from this project's bundled `world-atlas` data (`cosmos-map.ts`)
rather than through the DStatus SDK. A light mode was added (the source is dark only): the
starfield switches to subtractive blending on a paper-coloured background, the globe reads its
colours from a palette, and the chart series colours became CSS variables.

## What was rewritten

The source is built on the DStatus theme SDK (`window.DStatusTheme`). Jiwo Probe has no such
SDK, so the pages were written again against Jiwo's own data model and shared modules, reusing
the source's class names and layout: `CosmosApp.tsx` (shell, header, telemetry dock),
`CosmosHome.tsx`, `CosmosCard.tsx`, `CosmosNode.tsx`, `CosmosLatency.tsx`, `CosmosForward.tsx`,
`CosmosQuality.tsx` (the latency matrix, after the source's `NetworkQualityPage`), `cosmos-quality.ts`, `cosmos-model.ts`,
`cosmos-ui.tsx`, `cosmos-settings.ts` and `cosmos-jiwo.css`.

## What was not ported

The service-status page, the network-quality page's compare drawer, per-target ranking and
peak-hours mode, the IP information tab, node pinning,
the admin-side theme settings (replaced by a visitor-side accent / motion choice), page
transitions through the View Transitions API, compact cards, and anything else that depends on
DStatus-only data or SDK features.

DStatus and Obsidian Cosmos are the names of their respective projects; this port is not
affiliated with or endorsed by them.

## License of the source

```
MIT License

Copyright (c) 2026 Colex

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
