// Work by other people that the website shows. docs/CREDITS.md has the same list with more detail.
export interface Credit {
  what: string
  who: string
  licence: 'CC0 1.0' | 'CC BY 4.0'
  source: string
}
const KHRONOS = 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/'
export const LICENCES = {
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
}
export const CREDITS: Credit[] = [
  { what: 'Glam velvet sofa', who: 'Eric Chadwick', licence: 'CC BY 4.0', source: `${KHRONOS}GlamVelvetSofa` },
  {
    what: 'Leather sofa, original model',
    who: 'Fran Calvente',
    licence: 'CC0 1.0',
    source: `${KHRONOS}SheenWoodLeatherSofa`,
  },
  {
    what: 'Leather sofa, improvements',
    who: 'Eric Chadwick',
    licence: 'CC BY 4.0',
    source: `${KHRONOS}SheenWoodLeatherSofa`,
  },
  { what: 'Silk pouf', who: 'Eric Chadwick', licence: 'CC BY 4.0', source: `${KHRONOS}SpecularSilkPouf` },
  {
    what: 'Potted plant, original model',
    who: 'Rico Cilliers',
    licence: 'CC0 1.0',
    source: `${KHRONOS}DiffuseTransmissionPlant`,
  },
  {
    what: 'Potted plant, improvements',
    who: 'Eric Chadwick',
    licence: 'CC BY 4.0',
    source: `${KHRONOS}DiffuseTransmissionPlant`,
  },
  { what: 'Lounge chair', who: 'Eric Chadwick', licence: 'CC0 1.0', source: `${KHRONOS}SheenChair` },
  {
    what: 'Flowers in a vase',
    who: 'Eric Chadwick and Rico Cilliers',
    licence: 'CC0 1.0',
    source: `${KHRONOS}GlassVaseFlowers`,
  },
  {
    what: 'Chair, tables, lamps, cushion, basket, books, mug, vase, kettle and small plants',
    who: 'Vuena',
    licence: 'CC0 1.0',
    source: 'https://github.com/Vuena/free-apartment-props-cc0',
  },
  {
    what: 'Light from the surroundings',
    who: 'Poly Haven, packed by pmndrs',
    licence: 'CC0 1.0',
    source: 'https://github.com/pmndrs/assets',
  },
]
