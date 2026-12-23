import { create } from 'zustand'

/** draft: fastest. balanced: soft shading. high: finer shading and shadows from lamps too. */
export type Quality = 'draft' | 'balanced' | 'high'
export const QUALITIES: [Quality, string][] = [
  ['draft', 'Fast'],
  ['balanced', 'Balanced'],
  ['high', 'Best'],
]
const KEY = 'picture-quality'

/** Computers that draw 3D without a graphics card start with the fast setting. */
function guess(): Quality {
  try {
    const kept = localStorage.getItem(KEY)
    if (QUALITIES.some(([q]) => q === kept)) return kept as Quality
  } catch {
    /* storage is not allowed here */
  }
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return 'draft'
  const info = gl.getExtension('WEBGL_debug_renderer_info'),
    name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return /swiftshader|llvmpipe|software|basic render/i.test(name) ? 'draft' : 'balanced'
}
export const useQuality = create<{ quality: Quality; set: (q: Quality) => void }>((set) => ({
  quality: guess(),
  set: (quality) => {
    try {
      localStorage.setItem(KEY, quality)
    } catch {
      /* lasts for this visit */
    }
    set({ quality })
  },
}))
