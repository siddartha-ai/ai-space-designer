import type { Surface } from './scene'

/** Mixes two #rrggbb colours. t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const x = p(a),
    y = p(b)
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v + (y[i] - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
const lum = (h: string) => {
  const n = parseInt(h.slice(1), 16)
  return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255
}

/** Seeded random numbers, so a finish looks the same every time it is drawn. */
export function rng(s: number) {
  return () => {
    s |= 0
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface DrawnSurface {
  canvas: HTMLCanvasElement
  w: number
  h: number
}

/** Draws one repeat of a finish. w and h are the metres that repeat covers. */
export function drawSurface(f: Surface): DrawnSurface {
  const cv = document.createElement('canvas'),
    S = 1024
  cv.width = cv.height = S
  const g = cv.getContext('2d')!,
    c = f.color,
    m = f.material
  let R = rng(7)
  const s = (f.tile_cm || 60) / 100
  let w = 2,
    h = 2
  const fill = (col: string, x = 0, y = 0, a = S, b = S) => {
    g.fillStyle = col
    g.fillRect(x, y, a, b)
  }
  const speck = (n: number, cols: string[], a: number, b: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[(R() * cols.length) | 0]
      g.fillRect(R() * S, R() * S, a + R() * b, a + R() * b)
    }
  }
  const dark = lum(c) < 0.45,
    vein = dark ? mix(c, '#ffffff', 0.65) : mix(c, '#4d4a4c', 0.72)
  const grid = (n: number, draw: (q: number, i: number, j: number) => void, grout: string) => {
    const q = S / n
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        g.save()
        g.beginPath()
        g.rect(i * q, j * q, q, q)
        g.clip()
        g.translate(i * q, j * q)
        draw(q, i, j)
        g.restore()
      }
    g.strokeStyle = grout
    g.lineWidth = Math.max(3, (0.008 * S) / (n * s))
    for (let i = 0; i <= n; i++) {
      g.beginPath()
      g.moveTo(i * q, 0)
      g.lineTo(i * q, S)
      g.moveTo(0, i * q)
      g.lineTo(S, i * q)
      g.stroke()
    }
    w = h = n * s
  }
  const marble = (q: number, col: string, v: string) => {
    fill(mix(col, v, R() * 0.06), 0, 0, q, q)
    for (let i = 0; i < 9; i++) {
      const x = R() * q,
        y = R() * q,
        r = q * (0.15 + R() * 0.4),
        gr = g.createRadialGradient(x, y, 0, x, y, r)
      gr.addColorStop(0, v + '22')
      gr.addColorStop(1, v + '00')
      g.fillStyle = gr
      g.fillRect(0, 0, q, q)
    }
    for (let k = 0; k < 7; k++) {
      let x = R() * q * 1.4 - q * 0.2,
        y = -10,
        a = 0.9 + R() * 0.7
      const big = k < 2
      g.strokeStyle = v
      while (y < q + 10 && x < q * 1.3) {
        const nx = x + Math.cos(a) * q * 0.04,
          ny = y + Math.sin(a) * q * 0.04
        g.globalAlpha = (big ? 0.95 : 0.5) * (0.5 + R() * 0.5)
        g.lineWidth = (big ? q * 0.022 : q * 0.008) * (0.4 + R())
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(nx, ny)
        g.stroke()
        if (R() < 0.05) {
          g.beginPath()
          g.moveTo(x, y)
          g.lineTo(x - q * 0.15 * R(), y + q * 0.15 * R())
          g.stroke()
        }
        x = nx
        y = ny
        a = Math.max(0.35, Math.min(2, a + (R() - 0.5) * 0.6))
      }
    }
    g.globalAlpha = 1
  }
  const plank = (x: number, y: number, a: number, b: number, vert = false) => {
    const k = mix(c, R() < 0.5 ? '#2a1408' : '#fff1dc', R() * 0.2)
    fill(k, x, y, a, b)
    g.save()
    g.beginPath()
    g.rect(x, y, a, b)
    g.clip()
    g.strokeStyle = '#2a1408'
    for (let i = 0; i < 9; i++) {
      g.globalAlpha = 0.05 + R() * 0.1
      g.lineWidth = 1 + R() * 2
      g.beginPath()
      const o = R() * (vert ? a : b),
        e = (R() - 0.5) * 12
      if (vert) {
        g.moveTo(x + o, y)
        g.quadraticCurveTo(x + o + e, y + b / 2, x + o, y + b)
      } else {
        g.moveTo(x, y + o)
        g.quadraticCurveTo(x + a / 2, y + o + e, x + a, y + o)
      }
      g.stroke()
    }
    g.globalAlpha = 0.35
    g.lineWidth = 2
    g.strokeRect(x, y, a, b)
    g.restore()
  }
  if (m === 'marble') grid(4, (q) => marble(q, c, vein), mix(c, '#777777', 0.6))
  else if (m === 'checker')
    grid(
      4,
      (q, i, j) => ((i + j) % 2 ? marble(q, '#f1ede8', '#8a8586') : marble(q, c, mix(c, '#ffffff', 0.5))),
      '#8a8586',
    )
  else if (m === 'granite') {
    grid(2, () => {}, c)
    fill(c)
    speck(26000, [mix(c, '#000000', 0.5), mix(c, '#ffffff', 0.5), mix(c, '#000000', 0.2), mix(c, '#c08a7a', 0.4)], 1, 4)
    g.globalAlpha = 0.4
    g.strokeStyle = '#333'
    g.strokeRect(0, 0, S / 2, S / 2)
    g.strokeRect(S / 2, S / 2, S / 2, S / 2)
    g.globalAlpha = 1
  } else if (m === 'terrazzo') {
    const cols = ['#b5533c', '#3b3a3c', '#d9a441', '#8a9a8b', '#ffffff', '#9c8577']
    fill(c)
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = cols[(R() * 6) | 0]
      const x = R() * S,
        y = R() * S,
        r = 3 + R() * 11
      g.beginPath()
      for (let k = 0; k < 5; k++) {
        const a = k * 1.256 + R()
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
      }
      g.fill()
    }
    grid(2, () => {}, mix(c, '#777777', 0.4))
  } else if (m === 'tile' || m === 'terracotta')
    grid(
      6,
      (q) => {
        fill(mix(c, R() < 0.5 ? '#000000' : '#ffffff', R() * (m === 'tile' ? 0.05 : 0.16)), 0, 0, q, q)
      },
      mix(c, lum(c) > 0.7 ? '#777777' : '#eeeeee', 0.45),
    )
  else if (m === 'wood') {
    const n = 7
    for (let j = 0; j < n; j++) {
      const y = (j * S) / n,
        o = R() * S
      plank(o - S, y, S * 0.6, S / n)
      plank(o - S * 0.4, y, S * 0.4, S / n)
      plank(o, y, S * 0.6, S / n)
      plank(o + S * 0.6, y, S * 0.4, S / n)
    }
    w = 2.2
    h = 1
  } else if (m === 'herringbone') {
    // 4:1 blocks; the pattern repeats every 8 units both ways
    const u = S / 8
    for (let i = 0; i < 8; i++)
      for (const [x, y, a, b] of [
        [i, i, 4, 1],
        [i + 4, i - 3, 1, 4],
      ]) {
        const st = (R() * 1e9) | 0
        for (const dx of [-8, 0, 8])
          for (const dy of [-8, 0, 8]) {
            const X = x + dx,
              Y = y + dy
            if (X >= 8 || X + a <= 0 || Y >= 8 || Y + b <= 0) continue
            R = rng(st)
            plank(X * u, Y * u, a * u, b * u, b > a)
          }
        R = rng(st + 1)
      }
    w = h = 0.8
  } else if (m === 'concrete' || m === 'carpet' || m === 'paint') {
    fill(c)
    if (m !== 'paint') {
      speck(m === 'carpet' ? 60000 : 9000, [mix(c, '#000000', 0.14), mix(c, '#ffffff', 0.14)], 1, 3)
      if (m === 'concrete')
        for (let i = 0; i < 40; i++) {
          const x = R() * S,
            y = R() * S,
            r = 80 + R() * 200,
            q = g.createRadialGradient(x, y, 0, x, y, r),
            k = R() < 0.5 ? '#000000' : '#ffffff'
          q.addColorStop(0, k + '12')
          q.addColorStop(1, k + '00')
          g.fillStyle = q
          g.fillRect(0, 0, S, S)
        }
    }
    w = h = m === 'carpet' ? 1 : 3
  } else if (m === 'brick' || m === 'subway') {
    const b = m === 'brick',
      nx = 4,
      ny = b ? 12 : 8,
      a = S / nx,
      d = S / ny,
      p = b ? 9 : 5
    fill(b ? '#cbbfb3' : '#c9c5bf')
    for (let j = 0; j < ny; j++) {
      const cs = Array.from({ length: nx }, () => mix(c, R() < 0.5 ? '#000000' : '#ffffff', R() * (b ? 0.2 : 0.04)))
      for (let i = -1; i < nx; i++)
        fill(cs[(i + nx) % nx], i * a + (j % 2 ? a / 2 : 0) + p / 2, j * d + p / 2, a - p, d - p)
    }
    w = b ? 0.96 : 0.8
    h = b ? 0.9 : 0.8
  } else if (m === 'panel') {
    const n = 16
    for (let i = 0; i < n; i++) {
      plank((i * S) / n, 0, S / n, S, true)
      g.fillStyle = '#00000066'
      g.fillRect((i * S) / n, 0, 14, S)
    }
    w = 1.6
    h = 2.6
  } else if (m === 'stripe') {
    const n = 8
    for (let i = 0; i < n; i++) fill(i % 2 ? mix(c, '#ffffff', 0.75) : c, (i * S) / n, 0, S / n + 1, S)
    w = 1.2
    h = 1.2
  }
  return { canvas: cv, w, h }
}
