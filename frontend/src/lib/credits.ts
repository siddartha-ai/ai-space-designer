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
  {
    what: 'Most furniture: 3D models from Amazon Berkeley Objects',
    who: 'Data and 3D models: Amazon.com. Dataset: Matthieu Guillaumin, Thomas Dideriksen, Kenan Deng, Himanshu Arora (Amazon.com), Jasmine Collins and Jitendra Malik (UC Berkeley)',
    licence: 'CC BY 4.0',
    source: 'https://amazon-berkeley-objects.s3.amazonaws.com/index.html',
  },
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
  {
    what: 'Flowers in a vase',
    who: 'Eric Chadwick and Rico Cilliers',
    licence: 'CC0 1.0',
    source: `${KHRONOS}GlassVaseFlowers`,
  },
  {
    what: 'Cushion, basket, books, mug, vase and small plants',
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
