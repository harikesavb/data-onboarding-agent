import { AbsoluteFill, Audio, Composition, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion'
import { TIMELINE, TOTAL, type SceneT } from './data'
import { FPS, H, W } from './theme'
import { Background } from './components/Background'
import { Captions } from './components/Captions'
import { AppScene } from './scenes/AppScene'
import { ArchScene } from './scenes/ArchScene'
import { BuildScene } from './scenes/BuildScene'
import { CloseScene } from './scenes/CloseScene'
import { SolveScene } from './scenes/SolveScene'
import { Intro, OpenScene } from './scenes/OpenScene'

function SceneBody({ scene }: { scene: SceneT }) {
  switch (scene.id) {
    case 'intro': return <Intro />
    case 's01_open': return <OpenScene scene={scene} />
    case 's01b_solve': return <SolveScene scene={scene} />
    case 's02_arch': return <ArchScene scene={scene} />
    case 's07_build': return <BuildScene scene={scene} />
    case 's11_close': return <CloseScene scene={scene} />
    default: return <AppScene scene={scene} />
  }
}

function Fade({ children, dur }: { children: any; dur: number }) {
  const f = useCurrentFrame()
  const o = interpolate(f, [0, 10, dur - 6, dur], [0, 1, 1, 0.0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>
}

export function Demo() {
  return (
    <AbsoluteFill>
      <Background />
      {TIMELINE.map((s) => (
        <Sequence key={s.id} from={s.from} durationInFrames={s.dur} name={s.id}>
          <Fade dur={s.dur}><SceneBody scene={s} /></Fade>
          {s.voice && <Audio src={staticFile(s.voice.file)} />}
          {s.voice && <Captions voice={s.voice} />}
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}

export function Root() {
  return <Composition id="Demo" component={Demo} durationInFrames={TOTAL} fps={FPS} width={W} height={H} />
}
