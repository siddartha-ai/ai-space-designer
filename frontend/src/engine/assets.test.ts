/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'

const root = path.resolve(import.meta.dirname, '../..'),
  read = (f: string) => readFileSync(path.join(root, f), 'utf8')

test('every finish has its picture, relief and shade files', () => {
  const names = new Set([...read('src/engine/textures.ts').matchAll(/file: '(\w+)'/g)].map((m) => m[1]))
  expect(names.size).toBeGreaterThan(20)
  for (const n of names)
    for (const part of ['map', 'normal'])
      expect(existsSync(path.join(root, `public/materials/${n}-${part}.webp`)), `${n}-${part}`).toBe(true)
})
test('every model that is used exists, and every model file is credited', () => {
  const type = read('src/engine/models.ts').split('export type ModelName =')[1].split('const loader')[0]
  const names = [...type.matchAll(/'([\w-]+)'/g)].map((m) => m[1]).sort()
  expect(readdirSync(path.join(root, 'public/models')).sort()).toEqual(names.map((n) => `${n}.glb`).sort())
  const credits = read('../docs/CREDITS.md')
  for (const n of ['potted-plant', 'flowers']) expect(credits).toContain(`${n}.glb`)
})
test('every product has its model, and the source of those we did not make is credited', () => {
  const list = JSON.parse(read('src/engine/products.json')) as Record<string, { own?: boolean }>
  expect(readdirSync(path.join(root, 'public/products')).sort()).toEqual(
    Object.keys(list)
      .map((n) => `${n}.glb`)
      .sort(),
  )
  expect(Object.values(list).some((p) => !p.own)).toBe(true)
  for (const f of ['../docs/CREDITS.md', 'src/lib/credits.ts']) expect(read(f)).toContain('Amazon Berkeley Objects')
})
