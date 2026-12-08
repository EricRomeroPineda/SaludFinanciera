export const backgroundModes = {
  mosaic: { label: 'Mosaico', size: '320px auto', repeat: 'repeat', position: 'left top' },
  centered: { label: 'Centrado', size: 'auto', repeat: 'no-repeat', position: 'center' },
  stretched: { label: 'Extendido', size: '100% 100%', repeat: 'no-repeat', position: 'center' },
}

export function isBackgroundPhoto(photo) {
  return typeof photo === 'string' && /^\/api\/background-photo\/[1-9]\d*\/[a-z0-9@._+%!-]+\/[a-f0-9-]{36}\.webp$/i.test(photo)
}
