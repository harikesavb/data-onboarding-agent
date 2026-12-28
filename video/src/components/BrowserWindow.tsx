import type { ReactNode } from 'react'
import { c, sans } from '../theme'

export const CHROME_H = 42

export function BrowserWindow({ width, height, url, children }: { width: number; height: number; url: string; children: ReactNode }) {
  return (
    <div style={{
      width, height: height + CHROME_H, borderRadius: 12, overflow: 'hidden', background: '#fff',
      boxShadow: '0 50px 120px rgba(0,0,0,0.65), 0 18px 40px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.08)',
    }}>
      <div style={{ height: CHROME_H, background: 'linear-gradient(180deg,#22262e,#1b1e25)', display: 'flex', alignItems: 'center',
        gap: 14, padding: '0 14px', borderBottom: '1px solid #0e1014' }}>
        <div style={{ display: 'flex', gap: 7 }}>
          {['#ff5f57', '#febc2e', '#28c840'].map((col) => <span key={col} style={{ width: 11, height: 11, borderRadius: 6, background: col, opacity: 0.85 }} />)}
        </div>
        <div style={{ display: 'flex', gap: 8, color: '#9aa2ae' }}>
          <span style={{ fontSize: 15 }}>‹</span><span style={{ fontSize: 15 }}>›</span>
        </div>
        <div style={{ flex: 1, height: 26, borderRadius: 7, background: '#121419', border: '1px solid #2a2f38', display: 'flex',
          alignItems: 'center', padding: '0 12px', gap: 8, fontFamily: sans, fontSize: 13.5, color: '#c8cdd5', overflow: 'hidden', whiteSpace: 'nowrap' }}>
          <svg width="11" height="12" viewBox="0 0 11 12"><rect x="1.5" y="5" width="8" height="6" rx="1.2" fill="none" stroke="#7d8594" /><path d="M3.3 5V3.6a2.2 2.2 0 014.4 0V5" fill="none" stroke="#7d8594" /></svg>
          <span style={{ color: c.muted }}>localhost:8765</span><span>{url.replace(/^\/?/, '/')}</span>
        </div>
      </div>
      <div style={{ position: 'relative', width, height, overflow: 'hidden', background: '#fff' }}>{children}</div>
    </div>
  )
}
