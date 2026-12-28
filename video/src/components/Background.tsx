import { AbsoluteFill, useCurrentFrame } from 'remotion'
import { c } from '../theme'

/** Dark stage with two slow light pools, a vignette and film grain. */
export function Background() {
  const f = useCurrentFrame()
  const a = Math.sin(f / 240) * 120
  const b = Math.cos(f / 300) * 140
  return (
    <AbsoluteFill style={{ background: c.bg }}>
      <AbsoluteFill style={{
        background: `radial-gradient(900px 700px at ${420 + a}px ${260 + b * 0.4}px, rgba(70,110,220,0.20), transparent 70%),
                     radial-gradient(1000px 800px at ${1500 - b}px ${860 + a * 0.3}px, rgba(40,160,150,0.10), transparent 70%),
                     radial-gradient(1400px 900px at 960px 540px, #141821, ${c.bg} 75%)`,
      }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)' }} />
      <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, opacity: 0.07, mixBlendMode: 'overlay' }}>
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={f % 50} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
    </AbsoluteFill>
  )
}
