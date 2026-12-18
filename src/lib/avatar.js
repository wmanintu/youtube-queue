// Profile pictures. A custom picture is a small square JPEG stored as a data
// URL on users/{uid}.customPhoto (no Firebase Storage needed); otherwise the
// Google account picture (photoURL) is used.

import { t } from './i18n.js'

export const AVATAR_SIZE = 256
// Keep in step with firestore.rules (users/{uid}.customPhoto size cap).
export const AVATAR_MAX_CHARS = 200_000
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
export const AVATAR_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/

// The picture to show for a profile or the signed-in user, or '' for none.
export function profilePhoto(p) {
  if (!p) return ''
  return p.customPhoto || p.photoURL || ''
}

// '' when the chosen file can be used, otherwise the message to show.
export function checkImageFile(file) {
  if (!file) return t('photo.choose')
  if (!/^image\//.test(file.type || '')) return t('photo.notImage')
  if (file.size > MAX_UPLOAD_BYTES) return t('photo.tooBig')
  return ''
}

// Centre square crop of a w×h image: the source rectangle to draw.
export function squareCrop(w, h) {
  const side = Math.min(w, h)
  return { sx: Math.floor((w - side) / 2), sy: Math.floor((h - side) / 2), side }
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable image')) }
    img.src = url
  })
}

// Reads an image file and returns a square JPEG data URL (AVATAR_SIZE px),
// lowering the quality if needed to stay under AVATAR_MAX_CHARS.
export async function fileToAvatar(file) {
  const img = await loadImage(file)
  const { sx, sy, side } = squareCrop(img.naturalWidth || img.width, img.naturalHeight || img.height)
  if (!side) throw new Error('unreadable image')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = AVATAR_SIZE
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // transparent PNGs get a white background in JPEG
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
  ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  for (const q of [0.85, 0.7, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length <= AVATAR_MAX_CHARS && AVATAR_DATA_URL.test(url)) return url
  }
  throw new Error('picture too large')
}
