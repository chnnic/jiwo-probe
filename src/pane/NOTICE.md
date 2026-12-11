# Pane theme visual reference

Jiwo's Pane theme is an independent implementation written for Jiwo's own data model and
components. Two open-source projects were studied for it:

- **Komari Pane** — [PRSSTRA/komari-theme-pane](https://github.com/PRSSTRA/komari-theme-pane)
  (MIT License, Copyright (c) 2026 Prstra; reference version 1.0.5, revision `1de1aeb`).
  The page structure follows it: status pill and appearance controls in the header, a large
  faded wordmark behind the overview, three overview panels (dot-matrix world map with a
  day/night terminator, network slat charts, live events), a nodes panel with continent
  tabs, search, card / list switch and sort, and a detail dialog with KPI tiles and
  load / ping slat charts.
- **Solid Glass** — [deeplethe/solid-glass](https://github.com/deeplethe/solid-glass)
  (MIT License, Copyright (c) 2026 DeepLethe). The material rules follow it: the finish
  lives at the edge (rim, hairline, shadow) rather than across the face, neutral grey,
  three thicknesses (panel, card, popover), recessed grooves for tracks and tab trays,
  and one shared hover / selected state.

No source files, stylesheets, fonts, images or other assets from either project are bundled.
The layout, the canvas charts, the dot-matrix map and the stylesheet were rewritten in React,
TypeScript and plain CSS; colour values were chosen for this theme (the references use
OKLCH tokens, this theme uses its own sRGB values), and all data comes from the MiaoMiaoWuX
controller snapshot that the other Jiwo themes already use. Komari, Komari Pane and Solid
Glass are the names of their respective projects; this theme is not affiliated with or
endorsed by them.
