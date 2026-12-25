/** Longest edge of a stored connection photo, in pixels. */
export const PHOTO_MAX_EDGE = 512
const PHOTO_QUALITY = 0.85
const MAX_SOURCE_BYTES = 25 * 1024 * 1024

/** Scales width × height down (never up) so the longest edge fits within maxEdge. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * Shrinks a picked image and re-encodes it as JPEG. Re-encoding through a canvas keeps only
 * pixels, so metadata such as GPS location and camera details never leaves the device.
 */
export async function preparePhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.')
  if (file.size > MAX_SOURCE_BYTES) throw new Error('That image is too large. Choose one under 25 MB.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('This image format cannot be read here. Try a JPEG or PNG.')
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_EDGE)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not process the image.')
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_QUALITY))
  if (!blob) throw new Error('Could not process the image.')
  return blob
}
