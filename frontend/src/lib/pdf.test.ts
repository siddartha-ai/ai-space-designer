import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { PLAIN_BUDGET } from '../engine/budget'
import { rowsOf } from '../engine/quantities'
import { SHOWROOMS } from '../engine/showrooms'
import { buildScene } from '../engine/starters'
import { writeFileSync } from 'node:fs'
import { listPdf, planPdf, summaryPdf } from './pdf'

const about = { name: 'Café Noir & Søn', category: 'home', date: new Date('2026-12-23') } as const
const open = async (b: Blob, name: string) => {
  const bytes = new Uint8Array(await b.arrayBuffer())
  if (process.env.PDF_DIR) writeFileSync(`${process.env.PDF_DIR}/${name}.pdf`, bytes)
  return PDFDocument.load(bytes)
}
const house = buildScene({
  category: 'home',
  units: 'm',
  length: 12,
  width: 9,
  height: 2.8,
  rooms: 5,
  floors: 2,
}).scene!

test('a floor plan has one page for each floor and opens again', async () => {
  const doc = await open(await planPdf(house, about), 'plan')
  expect(doc.getPageCount()).toBe(2)
  expect(doc.getTitle()).toBe('Café Noir & Søn: Floor plan')
  await open(await planPdf(SHOWROOMS.oak(), about), 'oak')
})

test('lists and the summary open again, also with letters that PDF fonts do not have', async () => {
  const rows = rowsOf(house, {
    ...PLAIN_BUDGET,
    currency: '₹',
    lines: Object.fromEntries(
      rowsOf(house, PLAIN_BUDGET)
        .slice(0, 6)
        .map((r, i) => [r.key, { price: 1250 + i }]),
    ),
  })
  for (const list of ['materials', 'furniture'] as const)
    expect((await open(await listPdf(house, rows, '₹', list, about), list)).getPageCount()).toBeGreaterThan(0)
  const doc = await open(await summaryPdf(house, rows, '₹', { ...about, name: 'मेरा घर' }), 'summary')
  expect(doc.getPageCount()).toBeGreaterThan(0)
})
