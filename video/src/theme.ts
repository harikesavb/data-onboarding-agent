import { loadFont as loadInter } from '@remotion/google-fonts/Inter'
import { loadFont as loadMono } from '@remotion/google-fonts/JetBrainsMono'

export const sans = loadInter('normal', { weights: ['400', '500', '600', '700'], subsets: ['latin'] }).fontFamily
export const mono = loadMono('normal', { weights: ['400', '500'], subsets: ['latin'] }).fontFamily

export const FPS = 30
export const W = 1920
export const H = 1080

export const c = {
  bg: '#0c0e12',
  bg2: '#12151b',
  panel: '#161a21',
  line: '#262b35',
  lineStrong: '#353b47',
  ink: '#eef0f3',
  muted: '#8b93a1',
  faint: '#5a6270',
  accent: '#5b8cff',
  accentSoft: 'rgba(91,140,255,0.14)',
  ok: '#3ecf8e',
  warn: '#f0b44c',
  bad: '#f06a6a',
}

export const methodColor: Record<string, string> = {
  GET: '#8b93a1', POST: '#5b8cff', PUT: '#f0b44c', PATCH: '#f0b44c', DELETE: '#f06a6a',
}
