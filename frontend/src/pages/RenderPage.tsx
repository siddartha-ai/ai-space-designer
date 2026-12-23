import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { useQuality, type Quality } from '../engine/quality'
import SceneView, { type CameraView } from '../engine/SceneView'
import { isCategory } from '../engine/scene'
import { buildScene, FLOOR_SIZE, STARTERS, starterScene } from '../engine/starters'

/** Development only: a bare view that scripts/gallery.mjs photographs for the example gallery. */
export default function RenderPage() {
  const [p] = useSearchParams(),
    kind = p.get('scene'),
    category = isCategory(kind) ? kind : 'cafe',
    rooms = Number(p.get('rooms') ?? 1),
    floors = Number(p.get('floors') ?? 1)
  const [length, width, height] = FLOOR_SIZE[category] ?? STARTERS[category].size
  const scene =
    rooms > 1 || floors > 1
      ? buildScene({ category, units: 'm', length, width, height, rooms, floors }).scene!
      : starterScene(category)
  if (p.get('light') === 'evening') scene.lighting.preset = 'evening'
  const quality = p.get('quality')
  useEffect(() => {
    if (quality) useQuality.setState({ quality: quality as Quality })
  }, [quality])
  return (
    <div className="fixed inset-0 bg-stage">
      <SceneView
        scene={scene}
        view={(p.get('view') as CameraView) ?? 'inside'}
        label="render"
        low={p.has('low')}
        level={p.get('level') === 'all' ? 'all' : Number(p.get('level') ?? 0)}
      />
    </div>
  )
}
