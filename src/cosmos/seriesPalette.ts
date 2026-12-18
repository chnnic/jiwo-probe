// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md).
import { useLayoutEffect, useRef } from "react";

// 本站改动（浅色模式）：色值改成 CSS 变量（定义在 cosmos-jiwo.css，深色是上游原来的 12 个颜色，浅色各有一个更深的版本）。
export const LINE_COLORS = Array.from({ length: 12 }, (_, slot) => `var(--cz-line-${slot + 1})`);

/** Keep surviving lines in their colour slots and restore old slots when available. */
export function useSeriesPalette(scope: string, ids: string[]): Map<string, string> {
  const last = useRef({ scope, active: new Map<string, string>(), history: new Map<string, string>() });
  const previous = last.current.scope === scope ? last.current : null;
  const colors = previous && ids.length === previous.active.size && [...previous.active.keys()].every((id, i) => id === ids[i])
    ? previous.active : assignSlots(ids, previous);

  useLayoutEffect(() => {
    if (previous?.active === colors) return;
    const history = previous?.history ?? new Map<string, string>();
    for (const [id, color] of colors) history.set(id, color);
    last.current = { scope, active: colors, history };
  }, [scope, colors, previous]);

  return colors;
}

function assignSlots(ids: string[], previous: { active: Map<string, string>; history: Map<string, string> } | null) {
  const colors = new Map<string, string>();
  const used = new Set<string>();
  for (const id of ids) {
    const old = previous?.active.get(id);
    if (old) {
      colors.set(id, old);
      used.add(old);
    }
  }
  for (const id of ids) {
    if (colors.has(id)) continue;
    const old = previous?.history.get(id);
    const color = old && !used.has(old) ? old :
      LINE_COLORS.find((slot) => !used.has(slot)) ?? LINE_COLORS[colors.size % LINE_COLORS.length];
    colors.set(id, color);
    used.add(color);
  }

  return new Map(ids.map((id) => [id, colors.get(id)!]));
}
