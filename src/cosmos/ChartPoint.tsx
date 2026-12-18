// Ported from Obsidian Cosmos (MIT, Copyright (c) 2026 Colex; see NOTICE.md).
import { useId, type Ref } from "react";

interface ChartPointProps {
  ref?: Ref<SVGSVGElement>;
  color: string;
  className?: string;
  x?: string;
  y?: string;
  pulse?: boolean;
}

// Place the point in the outer SVG viewport so only its position scales with the plot.
export function ChartPoint({ ref, color, className = "", x, y, pulse }: ChartPointProps) {
  const glowId = `point-glow-${useId().replace(/:/g, "")}`;
  return (
    <svg ref={ref} className={`chart-point ${className}`} x={x} y={y} width="1" height="1"
      overflow="visible" color={color} pointerEvents="none" aria-hidden="true">
      <defs>
        <radialGradient id={glowId}>
          <stop offset="0%" stopColor="currentColor" stopOpacity={pulse ? ".42" : ".28"} />
          <stop offset="48%" stopColor="currentColor" stopOpacity={pulse ? ".16" : ".09"} />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r={pulse ? "7" : "5.2"} fill={`url(#${glowId})`} className={pulse ? "chart-point-glow is-live" : "chart-point-glow"} />
      <circle r="3.35" fill="var(--chart-dot-stroke, #0a0a0b)" />
      <circle r="2.15" fill="currentColor" />
      {pulse && <circle r="0.75" fill="#fff2d6" fillOpacity=".45" />}
    </svg>
  );
}
