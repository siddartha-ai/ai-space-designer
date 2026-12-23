// Hands a finished file to the person.
import { STATIC } from './env'

interface Downloads {
  save: (f: { filename: string; data: Blob }) => Promise<unknown>
}
/** A name that every computer accepts */
export const fileName = (name: string, what: string, ending: string) => {
  const plain = [...`${name} ${what}`.trim()].filter((c) => c >= ' ' && !'\\/:*?"<>|'.includes(c)).join('')
  return `${plain.replace(/\s+/g, ' ').replace(/^\.+/, '').slice(0, 100).trim() || 'design'}.${ending}`
}

/** Gives the name it was saved under, or null when the person said no. */
export async function saveFile(filename: string, data: Blob): Promise<string | null> {
  const host = STATIC ? ((await window.claude?.use('downloads').catch(() => null)) as Downloads | null) : null
  if (host) {
    // the preview runs inside Claude, which asks the person first and does not take 3D files as they are
    if (filename.endsWith('.glb')) {
      const { zipSync } = await import('three/examples/jsm/libs/fflate.module.js')
      const zip = zipSync({ [filename]: new Uint8Array(await data.arrayBuffer()) }, { level: 0 })
      data = new Blob([zip as Uint8Array<ArrayBuffer>])
      filename = filename.replace(/glb$/, 'zip')
    }
    try {
      await host.save({ filename, data })
      return filename
    } catch (e) {
      if ((e as { code?: string }).code === 'declined') return null
      throw new Error('This file could not be saved here. Wait a moment and try again.', { cause: e })
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  return filename
}
