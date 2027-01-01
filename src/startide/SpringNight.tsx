const trails = Array.from({ length: 64 }, (_, i) => {
  const radius = 43 + (i * 31 % 47)
  const x = Math.cos(i * 2.4) * radius
  const y = Math.sin(i * 2.4) * radius
  return <path key={i} d={`M0 0 Q${x * .65} ${y * .65} ${x} ${y + 22}`} pathLength="100" />
})

export function SpringNight() {
  return <div className="st-night" aria-hidden="true">
    {[0, 1].map(i => <svg key={i} viewBox="-100 -90 200 210" fill="none" stroke="currentColor" strokeLinecap="round">
      <path d="M0 120 Q-6 40 0 0" pathLength="100" />
      <g>{trails}</g>
    </svg>)}
    <i /><i /><i /><i /><i /><i />
  </div>
}
