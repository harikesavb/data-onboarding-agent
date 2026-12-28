/** Pointer with soft shadow, press squash and a motion trail. Coordinates are in the parent's pixels. */
export function Cursor({ x, y, px, py, pressed, scale = 1 }: {
  x: number; y: number; px: number; py: number; pressed: number; scale?: number
}) {
  const speed = Math.hypot(x - px, y - py)
  const ghosts = speed > 6 ? [0.66, 0.33] : []
  const arrow = (o: number, key: string, gx: number, gy: number) => (
    <svg key={key} width={30 * scale} height={34 * scale} viewBox="0 0 30 34"
      style={{ position: 'absolute', left: gx - 2 * scale, top: gy - 2 * scale, opacity: o, overflow: 'visible',
        transform: `scale(${1 - 0.14 * pressed})`, transformOrigin: '2px 2px',
        filter: 'drop-shadow(0 3px 4px rgba(0,0,0,0.35))' }}>
      <path d="M3 2 L3 25 L9 19.5 L13.2 29 L17 27.4 L12.9 18 L20.5 18 Z" fill="#fff" stroke="#111" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  )
  return (
    <>
      {ghosts.map((g, i) => arrow(0.16 + i * 0.12, `g${i}`, px + (x - px) * g, py + (y - py) * g))}
      {arrow(1, 'main', x, y)}
    </>
  )
}

export function Ripple({ x, y, p, scale = 1 }: { x: number; y: number; p: number; scale?: number }) {
  if (p <= 0 || p >= 1) return null
  const r = (8 + 30 * p) * scale
  return (
    <div style={{
      position: 'absolute', left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: '50%',
      border: `${2 * scale}px solid rgba(91,140,255,${0.85 * (1 - p)})`, background: `rgba(91,140,255,${0.18 * (1 - p)})`,
    }} />
  )
}
