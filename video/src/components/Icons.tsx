import type { NodeId } from '../events'

const P = { fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

export function Icon({ id, size = 28, color = '#cfd5df' }: { id: NodeId | 'check' | 'shield' | 'repair' | 'code'; size?: number; color?: string }) {
  const s = { ...P, stroke: color }
  const body = (() => {
    switch (id) {
      case 'browser': return <><rect x="3" y="5" width="22" height="18" rx="2.5" {...s} /><path d="M3 10h22" {...s} /><circle cx="6.5" cy="7.5" r=".6" fill={color} /><circle cx="9" cy="7.5" r=".6" fill={color} /></>
      case 'api': return <><path d="M10 7l-5 7 5 7M18 7l5 7-5 7" {...s} /><path d="M15.5 6l-3 16" {...s} /></>
      case 'sqlite':
      case 'warehouse': return <><ellipse cx="14" cy="7" rx="8" ry="3" {...s} /><path d="M6 7v14c0 1.7 3.6 3 8 3s8-1.3 8-3V7" {...s} /><path d="M6 14c0 1.7 3.6 3 8 3s8-1.3 8-3" {...s} /></>
      case 'worker': return <><circle cx="14" cy="14" r="3.5" {...s} /><path d="M14 4v3M14 21v3M4 14h3M21 14h3M6.9 6.9l2.1 2.1M19 19l2.1 2.1M6.9 21.1L9 19M19 9l2.1-2.1" {...s} /></>
      case 'duckdb': return <><rect x="4" y="5" width="20" height="18" rx="2" {...s} /><path d="M4 11h20M4 17h20M11 5v18M18 5v18" {...s} /></>
      case 'llm': return <><circle cx="8" cy="9" r="2.4" {...s} /><circle cx="20" cy="9" r="2.4" {...s} /><circle cx="14" cy="20" r="2.4" {...s} /><path d="M10.2 10l2.6 7.8M17.8 10l-2.6 7.8M10.4 9h7.2" {...s} /></>
      case 'dbt': return <><path d="M14 4l9 5-9 5-9-5 9-5z" {...s} /><path d="M5 14l9 5 9-5" {...s} /><path d="M5 19l9 5 9-5" {...s} /></>
      case 'quarantine': return <><rect x="5" y="5" width="18" height="18" rx="2.5" {...s} /><path d="M14 9.5v6" {...s} /><circle cx="14" cy="19" r=".8" fill={color} /></>
      case 'check': return <path d="M6 14.5l5 5L22 8.5" {...s} />
      case 'shield': return <><path d="M14 4l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-3z" {...s} /><path d="M10.5 14l2.5 2.5 4.5-5" {...s} /></>
      case 'repair': return <><path d="M21 11a7.5 7.5 0 10-1.2 7" {...s} /><path d="M21 5v6h-6" {...s} /></>
      case 'code': return <><path d="M10 9l-5 5 5 5M18 9l5 5-5 5" {...s} /></>
    }
  })()
  return <svg width={size} height={size} viewBox="0 0 28 28">{body}</svg>
}
