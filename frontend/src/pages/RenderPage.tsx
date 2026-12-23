import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { useQuality, type Quality } from '../engine/quality'
import SceneView, { type CameraView } from '../engine/SceneView'
import { toGlb, type Stage } from '../engine/exportScene'
import { rect } from '../engine/geometry'
import { isCategory, KINDS, surface, TIMES, type Kind, type Scene, type Time } from '../engine/scene'
import { cameraOf, setupFor, shotOf, type CameraName, type LightName } from '../engine/shoot'
import { SHOWROOMS } from '../engine/showrooms'
import { buildScene, FLOOR_SIZE, STARTERS, starterScene } from '../engine/starters'

declare global {
  interface Window {
    stage?: Stage | null
    glb?: () => Promise<string>
    design?: Scene
    setup?: (light: LightName, camera: CameraName, aspect: number) => object
  }
}
const keep = (s: Stage | null) => {
  window.stage = s
  window.glb = async () => {
    const bytes = new Uint8Array(await (await toGlb(window.stage!)).arrayBuffer())
    let out = ''
    for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768))
    return btoa(out)
  }
  window.setup = (light, camera, aspect) => {
    const room = window.design!.rooms[0],
      shot = camera === 'now' ? null : shotOf(window.design!, room, camera, aspect),
      stage = window.stage!,
      { exposure, contrast, light: lit, backdrop } = setupFor(window.design!, stage, { light })
    return {
      camera: cameraOf(shot, stage),
      light: lit,
      exposure,
      look: contrast === 'strong' ? 'AgX - Medium High Contrast' : undefined,
      backdrop,
    }
  }
}

/** Development only: a bare view that scripts/gallery.mjs photographs for the example gallery. */
export default function RenderPage() {
  const [p] = useSearchParams(),
    kind = p.get('scene'),
    category = isCategory(kind) ? kind : 'cafe',
    rooms = Number(p.get('rooms') ?? 1),
    floors = Number(p.get('floors') ?? 1)
  const [length, width, height] = FLOOR_SIZE[category] ?? STARTERS[category].size
  const show = p.get('show')
  const scene =
    show && Object.hasOwn(SHOWROOMS, show)
      ? SHOWROOMS[show as keyof typeof SHOWROOMS]()
      : rooms > 1 || floors > 1
        ? buildScene({ category, units: 'm', length, width, height, rooms, floors }).scene!
        : starterScene(category)
  const items = p
    .get('items')
    ?.split(',')
    .filter((k) => Object.hasOwn(KINDS, k)) as Kind[] | undefined
  if (items) {
    // pieces beside each other on a plain floor
    const gap = 0.35,
      total = items.reduce((n, k) => n + KINDS[k].w + gap, 0),
      deep = Math.max(...items.map((k) => KINDS[k].d)) + 1
    const base = scene.rooms[0]
    scene.openings = []
    scene.rooms = [
      { ...base, points: rect(total, deep), walls: surface('paint', '#f3f0ec'), floor: surface('concrete', '#d9d5cf') },
    ]
    let x = -total / 2
    scene.objects = items.map((kind, i) => {
      const { w, d, h, place } = KINDS[kind]
      x += w + gap
      return {
        id: `i${i}`,
        kind,
        room_id: base.id,
        x: x - w / 2 - gap / 2,
        z: place === 'hang' ? -deep / 2 : -deep / 2 + d / 2 + 0.3,
        y: place === 'hang' ? 0.4 + h / 2 : 0,
        rotation: Number(p.get('turn') ?? 0),
        color: p.get('color') ? `#${p.get('color')}` : null,
      }
    })
  }
  if (Object.hasOwn(TIMES, p.get('light') ?? '')) scene.lighting.preset = p.get('light') as Time
  const quality = p.get('quality')
  useEffect(() => {
    if (quality) useQuality.setState({ quality: quality as Quality })
  }, [quality])
  useEffect(() => {
    window.design = scene
  })
  return (
    <div className="fixed inset-0 bg-stage">
      <SceneView
        scene={scene}
        view={(p.get('view') as CameraView) ?? 'inside'}
        label="render"
        low={p.has('low')}
        onStage={keep}
        level={p.get('level') === 'all' ? 'all' : Number(p.get('level') ?? 0)}
      />
    </div>
  )
}
