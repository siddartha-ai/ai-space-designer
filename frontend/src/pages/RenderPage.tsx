import { useSearchParams } from 'react-router'
import RoomView, { type CameraView } from '../engine/RoomView'
import { isCategory } from '../engine/scene'
import { starterScene } from '../engine/starters'

/** Development only: a bare view that scripts/gallery.mjs photographs for the example gallery. */
export default function RenderPage() {
  const [p] = useSearchParams(),
    kind = p.get('scene'),
    scene = starterScene(isCategory(kind) ? kind : 'cafe')
  if (p.get('light') === 'evening') scene.lighting.preset = 'evening'
  return (
    <div className="fixed inset-0 bg-wine">
      <RoomView scene={scene} view={(p.get('view') as CameraView) ?? 'inside'} label="render" />
    </div>
  )
}
