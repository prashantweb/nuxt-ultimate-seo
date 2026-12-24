export type ImageType = 'jpeg' | 'png' | 'webp' | 'gif' | 'bmp' | 'tiff' | 'avif' | 'svg' | 'ico' | 'unknown'
export interface ImageInfo { type: ImageType, width?: number, height?: number }

/** Reads type and size from the first bytes of an image, whatever its name says. */
export function readImage(bytes: Uint8Array): ImageInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  try {
    if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG')
      return { type: 'png', width: view.getUint32(16), height: view.getUint32(20) }
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
      const kind = ascii(12, 16)
      const u24 = (at: number) => bytes[at]! | bytes[at + 1]! << 8 | bytes[at + 2]! << 16
      if (kind === 'VP8X')
        return { type: 'webp', width: u24(24) + 1, height: u24(27) + 1 }
      if (kind === 'VP8 ')
        return { type: 'webp', width: view.getUint16(26, true) & 0x3FFF, height: view.getUint16(28, true) & 0x3FFF }
      if (kind === 'VP8L') {
        const bits = view.getUint32(21, true)
        return { type: 'webp', width: (bits & 0x3FFF) + 1, height: (bits >>> 14 & 0x3FFF) + 1 }
      }
      return { type: 'webp' }
    }
    if (ascii(0, 3) === 'GIF')
      return { type: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) }
    if (ascii(0, 2) === 'BM')
      return { type: 'bmp', width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) }
    if (ascii(0, 4) === 'II*\0' || ascii(0, 4) === 'MM\0*')
      return { type: 'tiff' }
    // An icon file holds several sizes; the largest one counts.
    if (view.getUint32(0) === 0x00000100 && bytes[4]! > 0) {
      const sizes = Array.from({ length: Math.min(view.getUint16(4, true), 20) }, (_, i) => [bytes[6 + i * 16]! || 256, bytes[7 + i * 16]! || 256] as const)
      const [width, height] = sizes.sort((a, b) => b[0] - a[0])[0]!
      return { type: 'ico', width, height }
    }
    if (ascii(4, 8) === 'ftyp' && /avi[fs]/.test(ascii(8, 32)))
      return { type: 'avif' }
    if (bytes[0] === 0xFF && bytes[1] === 0xD8)
      return readJpeg(bytes, view)
    if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--.*?-->\s*)?<svg/is.test(ascii(0, Math.min(bytes.length, 1000))))
      return { type: 'svg' }
  }
  catch {
    // Too short or damaged; reported as unknown below.
  }
  return { type: 'unknown' }
}

function readJpeg(bytes: Uint8Array, view: DataView): ImageInfo {
  let turned = false
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xFF) {
      at++
      continue
    }
    const marker = bytes[at + 1]!
    if (marker === 0xFF || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
      at += marker === 0xFF ? 1 : 2
      continue
    }
    const length = view.getUint16(at + 2)
    // A phone photo may be stored sideways with a note to turn it.
    if (marker === 0xE1 && view.getUint32(at + 4) === 0x45786966)
      turned = exifOrientation(view, at + 10) >= 5
    if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
      const height = view.getUint16(at + 5)
      const width = view.getUint16(at + 7)
      return turned ? { type: 'jpeg', width: height, height: width } : { type: 'jpeg', width, height }
    }
    at += 2 + length
  }
  return { type: 'jpeg' }
}

function exifOrientation(view: DataView, start: number): number {
  try {
    const little = view.getUint16(start) === 0x4949
    const list = start + view.getUint32(start + 4, little)
    for (let i = 0; i < Math.min(view.getUint16(list, little), 100); i++) {
      const entry = list + 2 + i * 12
      if (view.getUint16(entry, little) === 0x0112)
        return view.getUint16(entry + 8, little)
    }
  }
  catch {
    // Damaged metadata; treat the photo as upright.
  }
  return 1
}
