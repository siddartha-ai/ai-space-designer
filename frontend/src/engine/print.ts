import * as THREE from 'three'
import { mix, rng } from './surfaces'

/** An abstract landscape in the chosen colour */
export function print(c: string, seed = 11) {
  const cv = document.createElement('canvas'),
    R = rng(seed)
  cv.width = 340
  cv.height = 430
  const g = cv.getContext('2d')!,
    sky = g.createLinearGradient(0, 0, 0, 430)
  sky.addColorStop(0, mix(c, '#f6ebdf', 0.72))
  sky.addColorStop(1, mix(c, '#fbf4ea', 0.9))
  g.fillStyle = sky
  g.fillRect(0, 0, 340, 430)
  g.fillStyle = mix(c, '#e8b48c', 0.25)
  g.beginPath()
  g.arc(214, 138, 56, 0, 7)
  g.fill()
  for (let k = 0; k < 5; k++) {
    g.fillStyle = mix(mix(c, '#f3dcc8', 0.6 - k * 0.12), '#2a1a1c', k * 0.13)
    g.beginPath()
    g.moveTo(0, 430)
    const y = 200 + k * 46,
      a = R() * 6,
      q = 20 + R() * 22
    for (let x = 0; x <= 340; x += 5) g.lineTo(x, y + Math.sin(x / (52 + k * 9) + a) * q + Math.sin(x / 21 + a * 2) * 5)
    g.lineTo(340, 430)
    g.fill()
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${R() < 0.5 ? '255,250,240' : '60,30,25'},${R() * 0.09})`
    g.fillRect(R() * 340, R() * 430, 2, 1)
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })
}
