import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import type { SceneT } from '../data'
import { FPS, c, mono, sans } from '../theme'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

const CRM = [
  ['Contact ID', 'Contact Name', 'E-mail Address', 'Mobile No.', 'Created On'],
  ['C-00001', 'Sharma, Meera', 'meera.sharma29@example.com', '+91 74572 23434', 'May 14 2024'],
  ['C-00002', 'Menon, Kabir', 'kabir.menon4@inbox.example', '8839036062', 'Jul 08 2024'],
  ['C-00003', 'Patel, Aarav', 'aarav.patel36@mail.test', '91-7509438221', 'Jul 09 2022'],
  ['C-00004', 'Brown, Emma', 'emma.brown94@example.com', '+91 85054 80284', 'Jun 11 2022'],
  ['C-00005', 'Iyer, Ananya', 'ananya.iyer@mail.test', '+91 99401 22871', 'Feb 02 2023'],
]
const POS = [
  'Bill No,Cust Ref,Txn Date,Amt (INR),Sts,Till,Cashier',
  'B20240001,C-00036,27/10/2025,"₹1,754.17",PAID,T5,Manoj',
  'B20240002,C-00078,31/05/2026,"₹11,408.44",PAID,T6,Ravi',
  'B20240003,C-00084,16/03/2025,"₹21,337.48",PAID,T4,Sunita',
  'B20240004,C-00106,17/07/2026,"₹10,415.68",PAID,T4,Ravi',
  'B20240005,C-00012,02/01/2026,"₹3,980.00",RFND,T2,Asha',
]
const SAP = [
  'KUNNR;VORNAME;NACHNAME;EMAIL_ADR;TELF1;ORT;LAND1;ERDAT',
  '0000000001;Kabir;Reddy;kabir.reddy7@inbox.example;+49 157 3477610;Köln;DE;20150226',
  '0000000002;Sara;Müller;sara.mueller3@mail.test;+49 160 4506598;Düsseldorf;DE;20170517',
  '0000000003;Lena;Schröder;lena.schroeder94@inbox.example;+49 154 1308508;Hamburg;DE;20210715',
  '0000000004;Ananya;Iyer;ananya.iyer26@mail.test;+49 175 5551347;Berlin;DE;20200319',
]

function Excel({ hl }: { hl: number }) {
  return (
    <div style={{ width: 700, borderRadius: 10, overflow: 'hidden', background: '#fff', fontFamily: '"Segoe UI", sans-serif' }}>
      <div style={{ height: 36, background: '#1f6e47', color: '#fff', display: 'flex', alignItems: 'center', padding: '0 14px', fontSize: 15, gap: 10 }}>
        <svg width="18" height="18" viewBox="0 0 18 18"><rect x="1.5" y="1.5" width="15" height="15" rx="2" fill="none" stroke="#fff" strokeWidth="1.4" /><path d="M1.5 6.5h15M1.5 11.5h15M7 1.5v15" stroke="#fff" strokeWidth="1.2" /></svg>
        crm_contacts.xlsx
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '34px 92px 130px 222px 132px 102px', fontSize: 13, color: '#222' }}>
        {['', 'A', 'B', 'C', 'D', 'E'].map((h) => <div key={h} style={{ background: '#f1f3f2', borderRight: '1px solid #dadcdb', borderBottom: '1px solid #dadcdb', textAlign: 'center', padding: '3px 0', color: '#666' }}>{h}</div>)}
        {CRM.map((row, r) => (
          <div key={r} style={{ display: 'contents' }}>
            <div style={{ background: '#f1f3f2', borderRight: '1px solid #dadcdb', borderBottom: '1px solid #e4e6e5', textAlign: 'center', padding: '5px 0', color: '#666' }}>{r + 1}</div>
            {row.map((v, i) => (
              <div key={i} style={{
                padding: '5px 6px', borderRight: '1px solid #e4e6e5', borderBottom: '1px solid #e4e6e5', whiteSpace: 'nowrap', overflow: 'hidden',
                fontWeight: r === 0 ? 600 : 400,
                background: (i === 1 && r > 0) ? `rgba(240,180,76,${0.35 * hl})` : r === 0 ? '#fafafa' : '#fff',
              }}>{v}</div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function Csv({ hl, sts }: { hl: number; sts: number }) {
  return (
    <div style={{ width: 720, borderRadius: 10, overflow: 'hidden', background: '#1b1d23', border: '1px solid #2c3039' }}>
      <div style={{ height: 34, background: '#24272e', display: 'flex', alignItems: 'center', padding: '0 14px', fontFamily: sans, fontSize: 14, color: '#c9ced6', gap: 8 }}>
        <span style={{ color: '#5fb57a', fontFamily: mono, fontSize: 12 }}>csv</span> pos_export.csv <span style={{ color: '#6b7280', marginLeft: 'auto', fontSize: 12 }}>UTF-8 with BOM · CRLF</span>
      </div>
      <div style={{ padding: '10px 0', fontFamily: mono, fontSize: 14.5, lineHeight: 1.75 }}>
        {POS.map((l, i) => (
          <div key={i} style={{ display: 'flex' }}>
            <span style={{ width: 40, textAlign: 'right', paddingRight: 14, color: '#545a66' }}>{i + 1}</span>
            <span style={{ color: i === 0 ? '#e6c07b' : '#cdd3dc', whiteSpace: 'pre' }}>
              {l.split(/("₹[^"]+"|Amt \(INR\)|Sts)/).map((p, k) => {
                if (p.startsWith('"₹') || p === 'Amt (INR)') return <span key={k} style={{ background: `rgba(240,180,76,${0.32 * hl})`, borderRadius: 3 }}>{p}</span>
                if (p === 'Sts' && sts > 0) return (
                  <span key={k} style={{ position: 'relative' }}>
                    <span style={{ opacity: 1 - sts, textDecoration: 'line-through' }}>Sts</span>
                    <span style={{ position: 'absolute', left: 0, top: -2, opacity: sts, color: c.bad, background: 'rgba(240,106,106,0.16)', borderRadius: 3, padding: '0 2px' }}>Status</span>
                  </span>
                )
                return <span key={k}>{p}</span>
              })}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Sap({ hl }: { hl: number }) {
  return (
    <div style={{ width: 760, borderRadius: 8, overflow: 'hidden', background: '#f4f1e8', border: '1px solid #d8d2c0' }}>
      <div style={{ height: 32, background: '#e6e1d2', display: 'flex', alignItems: 'center', padding: '0 14px', fontFamily: mono, fontSize: 13, color: '#4b4636' }}>
        LEGACY_CUSTOMERS.CSV <span style={{ marginLeft: 'auto', color: '#8a8370' }}>ISO-8859-1 · ';'</span>
      </div>
      <div style={{ padding: '10px 14px', fontFamily: mono, fontSize: 13, lineHeight: 1.85, color: '#2f2b22', whiteSpace: 'pre' }}>
        {SAP.map((l, i) => (
          <div key={i}>
            {i === 0
              ? l.split(';').map((h, k) => (
                <span key={k}><span style={{ background: `rgba(91,140,255,${0.28 * hl})`, borderRadius: 3, fontWeight: 600 }}>{h}</span>{k < 7 ? ';' : ''}</span>
              ))
              : l}
          </div>
        ))}
      </div>
    </div>
  )
}

const FIELDS = {
  customers: ['customer_id', 'first_name', 'last_name', 'email', 'phone', 'city', 'country', 'signup_date'],
  orders: ['order_id', 'customer_id', 'order_date', 'amount', 'currency', 'status'],
}

export function OpenScene({ scene }: { scene: SceneT }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / FPS
  const st = scene.voice!.sentences
  const at = (i: number, k = 0) => st[i].start + (st[i].end - st[i].start) * k
  const focus = t < at(1) ? -1 : t < at(2) ? 0 : t < at(3) ? 1 : t < at(4) ? 2 : -1
  const merge = clamp01((t - at(4)) / 0.9)
  const breakP = clamp01((t - at(5, 0.35)) / 0.6)

  const docs = [
    { el: <Excel hl={focus === 0 ? clamp01((t - at(1, 0.3)) * 3) : 0} />, x: -470, y: -70, z: 0, ry: 20, delay: 0.1 },
    { el: <Csv hl={focus === 1 ? clamp01((t - at(2, 0.4)) * 3) : 0} sts={0} />, x: 20, y: 110, z: -160, ry: 0, delay: 0.55 },
    { el: <Sap hl={focus === 2 ? clamp01((t - at(3, 0.3)) * 3) : 0} />, x: 470, y: -90, z: -60, ry: -20, delay: 1.0 },
  ]

  return (
    <>
      {/* floating documents */}
      <div style={{ position: 'absolute', inset: 0, perspective: 1700, opacity: 1 - merge, filter: merge > 0 ? `blur(${merge * 8}px)` : undefined }}>
        <div style={{ position: 'absolute', left: 960, top: 500, transformStyle: 'preserve-3d', transform: `rotateX(${6 - t * 0.15}deg) translateZ(${-merge * 300}px)` }}>
          {docs.map((d, i) => {
            const e = spring({ frame: frame - d.delay * FPS, fps, config: { damping: 18, stiffness: 60, mass: 1.2 } })
            const isF = focus === i
            const anyF = focus >= 0
            const fz = spring({ frame: isF ? frame - (st[i + 1]?.start ?? 0) * FPS : 0, fps, config: { damping: 20, stiffness: 90 } })
            const floatY = Math.sin(frame / 45 + i * 2) * 9
            const zz = d.z + (isF ? 240 * fz : 0) - (1 - e) * 900
            return (
              <div key={i} style={{
                position: 'absolute', transformStyle: 'preserve-3d',
                transform: `translate(-50%, -50%) translate3d(${d.x * (isF ? 1 - 0.55 * fz : 1)}px, ${d.y + floatY}px, ${zz}px) rotateY(${d.ry * (isF ? 1 - fz : 1)}deg)`,
                opacity: e * (anyF && !isF ? 0.5 : 1), filter: anyF && !isF ? 'blur(3px)' : undefined,
                boxShadow: '0 60px 120px rgba(0,0,0,0.6)', borderRadius: 10,
              }}>
                {d.el}
                <div style={{ position: 'absolute', inset: 0, borderRadius: 10, pointerEvents: 'none',
                  background: `linear-gradient(${110 + Math.sin(frame / 60 + i) * 20}deg, rgba(255,255,255,0) 35%, rgba(255,255,255,0.10) 50%, rgba(255,255,255,0) 65%)` }} />
              </div>
            )
          })}
        </div>
      </div>

      {/* merge into the target schema */}
      {merge > 0 && (
        <div style={{ position: 'absolute', inset: 0, opacity: merge }}>
          <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
            {[[0, 'customers'], [1, 'customers'], [2, 'orders']].map(([i, tbl]) => {
              const y1 = 300 + (i as number) * 190 + 60
              const x1 = 660
              const x2 = 1100
              const y2 = tbl === 'customers' ? 196 : 668
              const p = clamp01((t - at(4, 0.25) - (i as number) * 0.25) * 2)
              const broken = i === 2 && breakP > 0
              const path = `M${x1},${y1} C${x1 + 220},${y1} ${x2 - 220},${y2} ${x2},${y2}`
              return (
                <g key={i as number}>
                  <path d={path} fill="none" stroke={broken ? c.bad : c.accent} strokeOpacity={0.75} strokeWidth={2.2}
                    pathLength={1} strokeDasharray={broken ? '0.04 0.03' : `${p} 1`} />
                  {!broken && p > 0 && p < 1 && null}
                </g>
              )
            })}
          </svg>
          {[
            { name: 'crm_contacts.xlsx', head: 'Contact Name · E-mail Address · Created On', col: '#1f6e47' },
            { name: 'legacy_customers.csv', head: 'KUNNR · VORNAME · NACHNAME · ERDAT', col: '#8a8370' },
            { name: 'pos_export.csv', head: null, col: '#5fb57a' },
          ].map((d, i) => (
            <div key={d.name} style={{
              position: 'absolute', left: 200, top: 300 + i * 190, width: 460, height: 120, borderRadius: 14, padding: '18px 20px', boxSizing: 'border-box',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02)), #161a21', border: `1px solid ${i === 2 && breakP > 0 ? c.bad : 'rgba(255,255,255,0.09)'}`,
              boxShadow: '0 24px 50px rgba(0,0,0,0.5)', transform: `translateX(${(1 - merge) * -60}px)`,
            }}>
              <div style={{ fontFamily: mono, fontSize: 17, color: c.ink }}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: d.col, marginRight: 10 }} />{d.name}</div>
              <div style={{ fontFamily: mono, fontSize: 15, color: c.muted, marginTop: 14 }}>
                {d.head ?? (
                  <>Txn Date · Amt (INR) · <span style={{ position: 'relative', display: 'inline-block' }}>
                    <span style={{ opacity: 1 - breakP, textDecoration: breakP > 0 ? 'line-through' : undefined }}>Sts</span>
                    <span style={{ position: 'absolute', left: 0, top: 0, opacity: breakP, color: c.bad }}>Status</span>
                  </span></>
                )}
              </div>
            </div>
          ))}
          {(['customers', 'orders'] as const).map((tbl, i) => (
            <div key={tbl} style={{
              position: 'absolute', left: 1100, top: i === 0 ? 170 : 642, width: 380, borderRadius: 14, overflow: 'hidden',
              background: '#161a21', border: '1px solid rgba(91,140,255,0.35)', boxShadow: '0 0 50px rgba(91,140,255,0.15), 0 30px 60px rgba(0,0,0,0.55)',
              transform: `translateY(${(1 - merge) * 30}px)`,
            }}>
              <div style={{ padding: '14px 18px', fontFamily: mono, fontSize: 18, color: c.ink, borderBottom: '1px solid rgba(255,255,255,0.08)', background: 'rgba(91,140,255,0.1)' }}>{tbl}</div>
              {FIELDS[tbl].map((f, k) => {
                const p = clamp01((t - at(4, 0.2) - k * 0.08) * 4)
                return <div key={f} style={{ padding: '7px 18px', fontFamily: mono, fontSize: 16, color: '#cfd5df', opacity: p, borderBottom: '1px solid rgba(255,255,255,0.04)' }}>{f}</div>
              })}
            </div>
          ))}
          {breakP > 0 && (
            <div style={{ position: 'absolute', left: 1530, top: 700, maxWidth: 330, opacity: breakP, transform: `translateY(${(1 - breakP) * 10}px)`,
              padding: '10px 16px', borderRadius: 10, background: 'rgba(240,106,106,0.12)', border: '1px solid rgba(240,106,106,0.5)',
              fontFamily: sans, fontSize: 22, color: '#ffd0d0' }}>
              Column renamed → the old mapping no longer matches
            </div>
          )}
        </div>
      )}
    </>
  )
}

export function Intro() {
  const frame = useCurrentFrame()
  const { fps, durationInFrames } = useVideoConfig()
  const p = spring({ frame: frame - 6, fps, config: { damping: 200 }, durationInFrames: 40 })
  const out = interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const sweep = interpolate(frame, [10, 70], [-30, 130], { extrapolateRight: 'clamp' })
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: out }}>
      <div style={{
        fontFamily: sans, fontSize: 128, fontWeight: 700, letterSpacing: -4, color: c.ink, opacity: p,
        filter: `blur(${(1 - p) * 12}px)`, transform: `scale(${0.96 + 0.04 * p})`,
        backgroundImage: `linear-gradient(100deg, #eef0f3 ${sweep - 20}%, #ffffff ${sweep}%, #eef0f3 ${sweep + 20}%)`,
        WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent',
      }}>Data Onboarding</div>
      <div style={{ marginTop: 26, display: 'flex', alignItems: 'center', gap: 16, opacity: clamp01((frame - 30) / 15) }}>
        <span style={{ width: 40, height: 1, background: c.lineStrong }} />
        <span style={{ fontFamily: mono, fontSize: 20, color: c.muted, letterSpacing: 3 }}>ARCHITECTURE AND WALKTHROUGH</span>
        <span style={{ width: 40, height: 1, background: c.lineStrong }} />
      </div>
    </div>
  )
}
