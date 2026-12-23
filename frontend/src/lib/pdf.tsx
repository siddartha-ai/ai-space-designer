// Floor plans, lists and the project summary as PDF files. Loaded only when somebody asks for one.
import { Children, isValidElement, type ReactNode } from 'react'
import {
  concatTransformationMatrix,
  degrees,
  LineCapStyle,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib'
import { ObjectMark, Partitions, RoomHoles, StairsMark, WallBand } from '../components/PlanParts'
import { area, boundsOf, edges, inside, worldPoints } from '../engine/geometry'
import { finishName, GROUPS, money, shownPrice, shownQuantity, totals, unitName, type Row } from '../engine/quantities'
import {
  CATEGORIES,
  formatArea,
  formatLength,
  KINDS,
  type Category,
  type Point,
  type Room,
  type Scene,
} from '../engine/scene'

export interface About {
  name: string
  category: Category
  date: Date
}
const MM = 72 / 25.4,
  INK = '#2a0d12',
  MUTE = '#6f5a5d',
  WINE = '#6d1a29',
  LINE = '#e3d3d0'
const colour = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16)
  return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
/** Characters that the built-in fonts of a PDF have */
const PLAIN = /^[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/

interface TextOptions {
  size?: number
  bold?: boolean
  color?: string
  align?: 'left' | 'right' | 'middle'
  /** Anticlockwise, in degrees */
  turn?: number
  /** Cut off with dots beyond this */
  width?: number
}

class Paper {
  page!: PDFPage
  y = 0
  private pictures = new Map<string, { image: PDFImage; w: number }>()
  readonly doc: PDFDocument
  readonly about: About
  private font: PDFFont
  private strong: PDFFont
  private title: string
  private foot: string
  private constructor(doc: PDFDocument, fonts: [PDFFont, PDFFont], about: About, title: string, foot: string) {
    this.doc = doc
    ;[this.font, this.strong] = fonts
    this.about = about
    this.title = title
    this.foot = foot
  }
  static async make(about: About, title: string, foot: string) {
    const doc = await PDFDocument.create()
    doc.setTitle(`${about.name}: ${title}`)
    doc.setCreator('AI Space Designer')
    doc.setCreationDate(about.date)
    return new Paper(
      doc,
      [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)],
      about,
      title,
      foot,
    )
  }
  static edge = 14 * MM
  get right() {
    return this.page.getWidth() - Paper.edge
  }
  async add(wide = false, title = this.title) {
    this.page = this.doc.addPage(wide ? [297 * MM, 210 * MM] : [210 * MM, 297 * MM])
    const top = this.page.getHeight() - Paper.edge
    await this.text(this.about.name, Paper.edge, top - 14, {
      size: 17,
      bold: true,
      width: this.right - Paper.edge - 130,
    })
    await this.text(title, Paper.edge, top - 30, { size: 10, color: MUTE, width: this.right - Paper.edge - 130 })
    await this.text(day(this.about.date), this.right, top - 14, { size: 10, color: MUTE, align: 'right' })
    this.rule(top - 40, INK)
    this.y = top - 62
  }
  rule(y: number, color = LINE) {
    this.page.drawLine({ start: { x: Paper.edge, y }, end: { x: this.right, y }, thickness: 0.7, color: colour(color) })
  }
  /** A new page when less than this is left */
  async need(height: number) {
    if (this.y - height < Paper.edge + 22) await this.add()
  }
  width(text: string, size: number, bold = false) {
    return PLAIN.test(text)
      ? (bold ? this.strong : this.font).widthOfTextAtSize(text, size)
      : (this.picture(text, bold)?.w ?? 0) * size
  }
  /** Width of a line of text at size 1, drawn by the browser because the PDF fonts do not have its letters */
  private measure = new Map<string, { w: number }>()
  private picture(text: string, bold: boolean) {
    const key = `${bold}${text}`
    let m = this.measure.get(key)
    if (!m && typeof document !== 'undefined') {
      const g = document.createElement('canvas').getContext('2d')!
      g.font = `${bold ? 'bold ' : ''}100px Helvetica, Arial, sans-serif`
      m = { w: g.measureText(text).width / 100 + 0.04 }
      this.measure.set(key, m)
    }
    return m
  }
  private fit(text: string, width: number, size: number, bold: boolean) {
    if (this.width(text, size, bold) <= width) return text
    const letters = [...text]
    while (letters.length > 1 && this.width(`${letters.join('')}…`, size, bold) > width) letters.pop()
    return `${letters.join('').trimEnd()}…`
  }
  async text(
    words: string,
    x: number,
    y: number,
    { size = 10, bold = false, color = INK, align = 'left', turn = 0, width }: TextOptions = {},
  ) {
    let text = words.replace(/\s+/g, ' ')
    if (!PLAIN.test(text) && typeof document === 'undefined')
      text = [...text].map((c) => (PLAIN.test(c) ? c : '?')).join('')
    if (width) text = this.fit(text, width, size, bold)
    if (!text) return
    const w = this.width(text, size, bold),
      back = align === 'right' ? w : align === 'middle' ? w / 2 : 0,
      a = (turn * Math.PI) / 180,
      at = { x: x - back * Math.cos(a), y: y - back * Math.sin(a), rotate: degrees(turn) }
    if (PLAIN.test(text))
      return this.page.drawText(text, { ...at, size, font: bold ? this.strong : this.font, color: colour(color) })
    const key = `${bold}${color}${text}`
    let p = this.pictures.get(key)
    if (!p) {
      const c = document.createElement('canvas'),
        g = c.getContext('2d')!
      c.width = Math.max(1, Math.ceil((w / size) * 64))
      c.height = 96
      g.font = `${bold ? 'bold ' : ''}64px Helvetica, Arial, sans-serif`
      g.fillStyle = color
      g.fillText(text, 0, 68)
      p = { image: await this.doc.embedPng(c.toDataURL('image/png')), w: w / size }
      this.pictures.set(key, p)
    }
    const down = (28 / 64) * size
    this.page.drawImage(p.image, {
      x: at.x + down * Math.sin(a),
      y: at.y - down * Math.cos(a),
      width: w,
      height: 1.5 * size,
      rotate: at.rotate,
    })
  }
  /** Text over several lines, from the current place down */
  async paragraph(words: string, size = 10, color = INK, width = this.right - Paper.edge) {
    let line = ''
    const put = async () => {
      await this.need(size * 1.4)
      await this.text(line, Paper.edge, this.y, { size, color, width })
      this.y -= size * 1.4
    }
    for (const w of words.split(/\s+/)) {
      if (line && this.width(`${line} ${w}`, size) > width) {
        await put()
        line = w
      } else line = line ? `${line} ${w}` : w
    }
    if (line) await put()
  }
  async done(): Promise<Blob> {
    const pages = this.doc.getPages()
    for (const [i, p] of pages.entries()) {
      this.page = p
      await this.text(this.foot, Paper.edge, Paper.edge - 6, {
        size: 8,
        color: MUTE,
        width: this.right - Paper.edge - 60,
      })
      await this.text(`${i + 1} of ${pages.length}`, this.right, Paper.edge - 6, {
        size: 8,
        color: MUTE,
        align: 'right',
      })
    }
    return new Blob([(await this.doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
  }
}

/* ---------- drawings ---------- */
interface Pen {
  fill?: string
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: string
  opacity?: number
}
type Props = Pen & Record<string, unknown> & { children?: ReactNode }
const paint = (v?: string) => (v && v !== 'none' ? v : undefined)
const num = (v: unknown) => Number(v ?? 0)

/** The outline of a shape as an SVG path */
function outlineOf(type: string, p: Props): string | null {
  if (type === 'path') return String(p.d)
  if (type === 'polygon') return `M${String(p.points).replace(/,/g, ' ')}Z`
  if (type === 'circle') {
    const r = num(p.r)
    return `M${-r} 0A${r} ${r} 0 1 0 ${r} 0A${r} ${r} 0 1 0 ${-r} 0Z`
  }
  if (type !== 'rect') return null
  const x = num(p.x),
    y = num(p.y),
    w = num(p.width),
    h = num(p.height),
    r = Math.min(num(p.rx), w / 2, h / 2)
  if (!r) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
  const a = (dx: number, dy: number) => `A${r} ${r} 0 0 1 ${dx} ${dy}`
  return `M${x + r} ${y}H${x + w - r}${a(x + w, y + r)}V${y + h - r}${a(x + w - r, y + h)}H${x + r}${a(x, y + h - r)}V${y + r}${a(x + r, y)}Z`
}
/** The parts of an SVG transform as matrices */
function matrices(t: string) {
  return [...t.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)].map(([, name, list]) => {
    const [a, b] = list.split(/[\s,]+/).map(Number)
    if (name === 'translate') return concatTransformationMatrix(1, 0, 0, 1, a, b || 0)
    if (name === 'scale') return concatTransformationMatrix(a, 0, 0, b ?? a, 0, 0)
    const r = (a * Math.PI) / 180
    return concatTransformationMatrix(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0)
  })
}
/** Puts the same drawing that the website shows on paper, as lines that stay sharp at any size. */
export function drawOn(page: PDFPage, node: ReactNode, pen: Pen = { fill: '#000000' }): void {
  if (Array.isArray(node)) return node.forEach((n) => drawOn(page, n, pen))
  if (!isValidElement<Props>(node)) return
  const { type, props: p } = node
  if (typeof type === 'function') return drawOn(page, (type as (p: Props) => ReactNode)(p), pen)
  const own: Pen = { ...pen, opacity: num(pen.opacity ?? 1) * num(p.opacity ?? 1) }
  for (const k of ['fill', 'stroke', 'strokeWidth', 'strokeDasharray'] as const)
    if (p[k] !== undefined) Object.assign(own, { [k]: p[k] })
  if (p.transform) page.pushOperators(pushGraphicsState(), ...matrices(String(p.transform)))
  const d = typeof type === 'string' ? outlineOf(type, p) : null
  if (d) {
    const fill = paint(own.fill),
      stroke = paint(own.stroke)
    // drawSvgPath turns the page upside down, which this drawing already is
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, 0, 0))
    page.drawSvgPath(d, {
      x: 0,
      y: 0,
      color: fill ? colour(fill) : undefined,
      opacity: fill ? num(own.opacity) * (fill.length > 7 ? parseInt(fill.slice(7), 16) / 255 : 1) : undefined,
      borderColor: stroke ? colour(stroke) : undefined,
      borderWidth: stroke ? num(own.strokeWidth ?? 1) : 0,
      borderOpacity: stroke ? own.opacity : undefined,
      borderDashArray: own.strokeDasharray?.split(/[\s,]+/).map(Number),
      borderLineCap: LineCapStyle.Butt,
    })
    page.pushOperators(popGraphicsState())
  }
  Children.forEach(p.children, (c) => drawOn(page, c, own))
  if (p.transform) page.pushOperators(popGraphicsState())
}

const FloorDrawing = ({ scene, rooms, level }: { scene: Scene; rooms: Room[]; level: number }) => (
  <>
    {rooms.map((r) => (
      <g key={r.id} transform={`translate(${r.x} ${r.z})`}>
        <polygon points={r.points.join(' ')} fill="#ffffff" />
        <WallBand room={r} scene={scene} />
      </g>
    ))}
    {scene.stairs.map((s) => {
      // the top of stairs that come up from the floor below
      const r = scene.rooms.find((q) => q.id === s.room_id)!
      return r.level === level - 1 ? (
        <g key={s.id} transform={`translate(${r.x + s.x} ${r.z + s.z})`}>
          <StairsMark s={s} room={r} scene={scene} arriving />
        </g>
      ) : null
    })}
    {rooms.map((r) => (
      <g key={`in ${r.id}`} transform={`translate(${r.x} ${r.z})`}>
        <RoomHoles room={r} scene={scene} />
        <Partitions room={r} scene={scene} />
        {scene.stairs
          .filter((s) => s.room_id === r.id)
          .map((s) => (
            <g key={s.id} transform={`translate(${s.x} ${s.z})`}>
              <StairsMark s={s} room={r} scene={scene} />
            </g>
          ))}
        {scene.objects
          // rugs first, so that they do not hide what stands on them
          .filter((o) => o.room_id === r.id)
          .sort((a, b) => Number(KINDS[b.kind].place === 'flat') - Number(KINDS[a.kind].place === 'flat'))
          .map((o) => (
            <ObjectMark key={o.id} o={{ ...o, color: '#f4eeea' }} />
          ))}
      </g>
    ))}
  </>
)

const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 2000]
/** The point of a room that is farthest from its walls, for its name */
function middleOf(points: Point[]): Point {
  const b = boundsOf(points),
    far = (p: Point) =>
      Math.min(
        ...edges(points).map((e) => {
          const t = Math.max(0, Math.min(e.length, (p[0] - e.a[0]) * e.dir[0] + (p[1] - e.a[1]) * e.dir[1]))
          return Math.hypot(p[0] - e.a[0] - e.dir[0] * t, p[1] - e.a[1] - e.dir[1] * t)
        }),
      ),
    centre: Point = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
  let best: Point = points[0],
    most = -1
  for (let i = 0; i <= 20; i++)
    for (let k = 0; k <= 20; k++) {
      const p: Point = [b.x0 + ((b.x1 - b.x0) * i) / 20, b.z0 + ((b.z1 - b.z0) * k) / 20]
      if (!inside(p, points)) continue
      const v = far(p) - Math.hypot(p[0] - centre[0], p[1] - centre[1]) * 0.1
      if (v > most) [best, most] = [p, v]
    }
  return best
}

/** Every floor on a page of its own, at a real scale. */
export async function planPdf(scene: Scene, about: About): Promise<Blob> {
  const paper = await Paper.make(
    about,
    'Floor plan',
    'Sizes are inside sizes from the design. Measure on site before you build or order.',
  )
  for (const [level, { name }] of scene.levels.entries()) {
    const rooms = scene.rooms.filter((r) => r.level === level)
    if (!rooms.length) continue
    const b = boundsOf(rooms.flatMap(worldPoints)),
      size = [b.x1 - b.x0, b.z1 - b.z0],
      // walls, and the size lines beside them
      around = 34
    const room = (wide: boolean) => [
        (wide ? 297 : 210) * MM - 2 * Paper.edge - around * 2,
        (wide ? 210 : 297) * MM - 2 * Paper.edge - 62 - 34 - around * 2,
      ],
      scaleFor = (wide: boolean) => {
        const [w, h] = room(wide)
        return SCALES.find((s) => (size[0] * 1000 * MM) / s <= w && (size[1] * 1000 * MM) / s <= h) ?? 5000
      }
    const wide = scaleFor(true) < scaleFor(false) || (scaleFor(true) === scaleFor(false) && size[0] > size[1]),
      scale = scaleFor(wide),
      k = (1000 * MM) / scale
    await paper.add(wide, `${name}, floor plan 1:${scale}`)
    const { page } = paper,
      x = (page.getWidth() - size[0] * k) / 2,
      bottom = Paper.edge + 34 + around,
      top = paper.y + 14 - around,
      y = (top + bottom + size[1] * k) / 2
    /** From metres on the plan to points on the paper */
    const at = (p: Point): Point => [x + (p[0] - b.x0) * k, y - (p[1] - b.z0) * k]
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(k, 0, 0, -k, x - b.x0 * k, y + b.z0 * k))
    drawOn(page, <FloorDrawing scene={scene} rooms={rooms} level={level} />)
    page.pushOperators(popGraphicsState())

    const line = (a: Point, c: Point) =>
      page.drawLine({
        start: { x: a[0], y: a[1] },
        end: { x: c[0], y: c[1] },
        thickness: 0.6,
        color: colour(MUTE),
      })
    const plate = (cx: number, cy: number, w: number, h: number, turn = 0) => {
      const a = (turn * Math.PI) / 180
      page.drawRectangle({
        x: cx - (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a),
        y: cy - (w / 2) * Math.sin(a) - (h / 2) * Math.cos(a),
        width: w,
        height: h,
        rotate: degrees(turn),
        color: rgb(1, 1, 1),
        opacity: 0.85,
      })
    }
    // the length of every wall, just inside it
    for (const r of rooms)
      for (const e of edges(worldPoints(r))) {
        const text = formatLength(e.length, scene.units),
          w = paper.width(text, 7)
        if (e.length * k < w + 14) continue
        const [cx, cy] = at([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]),
          ix = cx - e.out[0] * 8,
          iy = cy + e.out[1] * 8
        let turn = (Math.atan2(-e.dir[1], e.dir[0]) * 180) / Math.PI
        if (turn > 91 || turn <= -89) turn += turn > 0 ? -180 : 180
        plate(ix, iy, w + 4, 9, turn)
        const a = (turn * Math.PI) / 180
        await paper.text(text, ix + 2.4 * Math.sin(a), iy - 2.4 * Math.cos(a), { size: 7, align: 'middle', turn })
      }
    for (const r of rooms) {
      const [cx, cy] = at(middleOf(worldPoints(r))),
        text = formatArea(area(r.points), scene.units),
        rb = boundsOf(r.points),
        most = Math.max(24, (rb.x1 - rb.x0) * k - 24),
        w = Math.min(most, Math.max(paper.width(r.name, 9, true), paper.width(text, 8)))
      plate(cx, cy, w + 8, 25)
      await paper.text(r.name, cx, cy + 3, { size: 9, bold: true, align: 'middle', width: most })
      await paper.text(text, cx, cy - 8, { size: 8, align: 'middle', width: most })
    }
    // the size of the whole floor
    const [x0, y0] = at([b.x0, b.z1]),
      [x1, y1] = at([b.x1, b.z0]),
      off = 0.15 * k + 14
    line([x0, y0 - off], [x1, y0 - off])
    line([x0, y0 - off - 4], [x0, y0 - off + 4])
    line([x1, y0 - off - 4], [x1, y0 - off + 4])
    await paper.text(formatLength(size[0], scene.units), (x0 + x1) / 2, y0 - off - 10, { size: 8, align: 'middle' })
    line([x0 - off, y0], [x0 - off, y1])
    line([x0 - off - 4, y0], [x0 - off + 4, y0])
    line([x0 - off - 4, y1], [x0 - off + 4, y1])
    await paper.text(formatLength(size[1], scene.units), x0 - off - 5, (y0 + y1) / 2, {
      size: 8,
      align: 'middle',
      turn: 90,
    })
    // a bar to check the print with
    const feet = scene.units !== 'm',
      one = feet ? 0.3048 : 1,
      steps = [1, 2, 5, 10, 20, 50].find((n) => n * one * k > 70) ?? 100,
      long = steps * one * k,
      by = Paper.edge + 14
    for (let i = 0; i < 2; i++)
      page.drawRectangle({
        x: Paper.edge + (i * long) / 2,
        y: by,
        width: long / 2,
        height: 4,
        color: colour(i ? '#ffffff' : INK),
        borderColor: colour(INK),
        borderWidth: 0.6,
      })
    await paper.text(
      `${steps} ${feet ? 'ft' : 'm'}. Print at 100% on A4 for a scale of 1:${scale}.`,
      Paper.edge + long + 8,
      by - 1,
      { size: 8, color: MUTE },
    )
  }
  return paper.done()
}

/* ---------- lists ---------- */
const ROUGH = 'Approximate, worked out from the design. Have quantities checked before you order.'
const MATERIAL = new Set(['floors', 'walls', 'ceilings', 'trim', 'openings'])
export const inList = (r: Row, list: 'materials' | 'furniture') =>
  list === 'materials' ? MATERIAL.has(r.group) : r.group === 'furniture' || r.group === 'lighting'

async function table(paper: Paper, rows: Row[], scene: Scene) {
  const x = Paper.edge,
    end = paper.right,
    cols = { quantity: end - 168, price: end - 80, total: end }
  const head = async () => {
    await paper.text('Quantity', cols.quantity, paper.y, { size: 8, color: MUTE, align: 'right' })
    await paper.text('Price each', cols.price, paper.y, { size: 8, color: MUTE, align: 'right' })
    await paper.text('Total', cols.total, paper.y, { size: 8, color: MUTE, align: 'right' })
    paper.y -= 14
  }
  await head()
  for (const g of totals(rows).groups) {
    await paper.need(60)
    await paper.text(GROUPS[g.group], x, paper.y, { size: 12, bold: true, color: WINE })
    if (g.open < g.lines)
      await paper.text(money(g.total, ''), cols.total, paper.y, { size: 10, bold: true, align: 'right' })
    paper.y -= 7
    paper.rule(paper.y)
    paper.y -= 14
    for (const r of rows.filter((q) => q.group === g.group)) {
      await paper.need(26)
      if (r.group !== 'other')
        paper.page.drawRectangle({
          x,
          y: paper.y - 3,
          width: 11,
          height: 11,
          color: colour(r.color),
          borderColor: colour(LINE),
          borderWidth: 0.6,
        })
      const wide = cols.quantity - x - 90,
        more = [r.detail, r.note].filter(Boolean).join('. ')
      await paper.text(r.name, x + 18, paper.y, { size: 10, width: wide })
      if (more) await paper.text(more, x + 18, paper.y - 11, { size: 8, color: MUTE, width: wide })
      const n = shownQuantity(r.quantity, r.unit, scene.units).toLocaleString('en')
      await paper.text(
        `${n}${r.group === 'other' ? '' : ` ${unitName(r.unit, scene.units, r.quantity)}`}`,
        cols.quantity,
        paper.y,
        {
          align: 'right',
        },
      )
      if (r.price !== null) {
        await paper.text(money(shownPrice(r.price, r.unit, scene.units), ''), cols.price, paper.y, { align: 'right' })
        await paper.text(money(r.total!, ''), cols.total, paper.y, { align: 'right' })
      } else await paper.text('No price', cols.total, paper.y, { size: 9, color: MUTE, align: 'right' })
      paper.y -= more ? 26 : 18
    }
    paper.y -= 8
  }
}
async function grandTotal(paper: Paper, rows: Row[], currency: string) {
  const t = totals(rows)
  await paper.need(40)
  paper.rule(paper.y, INK)
  paper.y -= 18
  await paper.text(`Estimated total${currency ? ` in ${currency}` : ''}`, Paper.edge, paper.y, { size: 12, bold: true })
  const none = t.open === rows.length
  await paper.text(none ? 'No prices yet' : money(t.total, ''), paper.right, paper.y, {
    size: 12,
    bold: true,
    align: 'right',
  })
  paper.y -= 14
  if (t.open && !none)
    await paper.paragraph(`${t.open} of ${rows.length} lines have no price yet, so the real total is higher.`, 9, MUTE)
}
/** The material list or the furniture list */
export async function listPdf(
  scene: Scene,
  rows: Row[],
  currency: string,
  list: 'materials' | 'furniture',
  about: About,
): Promise<Blob> {
  const paper = await Paper.make(about, list === 'materials' ? 'Material list' : 'Furniture and lighting list', ROUGH),
    mine = rows.filter((r) => inList(r, list))
  await paper.add()
  if (!mine.length) await paper.paragraph('Nothing has been added yet.')
  else {
    await table(paper, mine, scene)
    await grandTotal(paper, mine, currency)
  }
  return paper.done()
}

/** A few pages that tell the whole project: a picture, rooms with their finishes, and the budget by category. */
export async function summaryPdf(
  scene: Scene,
  rows: Row[],
  currency: string,
  about: About,
  picture?: Blob | null,
): Promise<Blob> {
  const paper = await Paper.make(about, `${CATEGORIES[about.category]}, project summary`, ROUGH)
  await paper.add()
  if (picture) {
    const bytes = await picture.arrayBuffer(),
      image = picture.type === 'image/png' ? await paper.doc.embedPng(bytes) : await paper.doc.embedJpg(bytes),
      s = Math.min((paper.right - Paper.edge) / image.width, 330 / image.height),
      w = image.width * s,
      h = image.height * s
    paper.y += 10
    paper.page.drawImage(image, { x: Paper.edge, y: paper.y - h, width: w, height: h })
    paper.y -= h + 22
  }
  const all = scene.rooms.reduce((n, r) => n + area(r.points), 0),
    count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  await paper.paragraph(
    [
      count(scene.rooms.length, 'room'),
      count(scene.levels.length, 'floor'),
      `${formatArea(all, scene.units)} of floor area`,
      count(scene.objects.length, 'piece of furniture and lighting', 'pieces of furniture and lighting'),
    ].join(', '),
    11,
  )
  paper.y -= 10
  for (const [level, { name }] of scene.levels.entries()) {
    const rooms = scene.rooms.filter((r) => r.level === level)
    if (!rooms.length) continue
    await paper.need(70)
    await paper.text(scene.levels.length > 1 ? name : 'Rooms', Paper.edge, paper.y, {
      size: 13,
      bold: true,
      color: WINE,
    })
    paper.y -= 7
    paper.rule(paper.y)
    paper.y -= 15
    for (const r of rooms) {
      await paper.need(44)
      const b = boundsOf(r.points)
      await paper.text(r.name, Paper.edge, paper.y, { size: 11, bold: true, width: 260 })
      await paper.text(
        `${formatLength(b.x1 - b.x0, scene.units)} × ${formatLength(b.z1 - b.z0, scene.units)}, ${formatLength(r.height, scene.units)} high, ${formatArea(area(r.points), scene.units)}`,
        paper.right,
        paper.y,
        { size: 9, color: MUTE, align: 'right' },
      )
      paper.y -= 14
      const own = [...new Set(Object.values(r.own_walls ?? {}).map(finishName))].filter(
        (n) => n !== finishName(r.walls),
      )
      await paper.paragraph(
        `Floor: ${finishName(r.floor)}. Walls: ${[finishName(r.walls), ...own].join(', ')}. Ceiling: ${finishName(r.ceiling)}.`,
        9,
      )
      paper.y -= 8
    }
    paper.y -= 6
  }
  const t = totals(rows)
  await paper.need(60 + t.groups.length * 16)
  await paper.text(`Budget${currency ? ` in ${currency}` : ''}`, Paper.edge, paper.y, {
    size: 13,
    bold: true,
    color: WINE,
  })
  paper.y -= 7
  paper.rule(paper.y)
  paper.y -= 15
  for (const g of t.groups) {
    await paper.text(GROUPS[g.group], Paper.edge, paper.y)
    await paper.text(count(g.lines, 'line'), Paper.edge + 180, paper.y, { size: 9, color: MUTE })
    await paper.text(
      g.open === g.lines ? 'No prices yet' : money(g.total, '') + (g.open ? `, ${g.open} without a price` : ''),
      paper.right,
      paper.y,
      { align: 'right', color: g.open === g.lines ? MUTE : INK },
    )
    paper.y -= 16
  }
  await grandTotal(paper, rows, currency)
  return paper.done()
}
