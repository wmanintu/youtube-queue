// Links and QR codes for sharing a music space. The QR picture is made in the
// browser (no outside service sees the link).

export function spaceUrl(slug, origin = typeof location !== 'undefined' ? location.origin : '') {
  return `${origin}/g/${encodeURIComponent(slug)}`
}

// A PNG data URL of the QR code for `text`: dark on white with a quiet border,
// so phones can scan it from a screen in light or dark theme.
export async function qrDataUrl(text, { width = 480 } = {}) {
  const QR = await import('qrcode')
  const toDataURL = QR.toDataURL ?? QR.default?.toDataURL
  return toDataURL(text, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  })
}

export const canNativeShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function'
