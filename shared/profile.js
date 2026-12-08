export const themes = [
  { id: 'verde', label: 'Verde' },
  { id: 'azul', label: 'Azul' },
  { id: 'violeta', label: 'Violeta' },
  { id: 'turquesa', label: 'Turquesa' },
  { id: 'rosa', label: 'Rosa' },
  { id: 'naranja', label: 'Naranja' },
  { id: 'rojo', label: 'Rojo' },
  { id: 'dorado', label: 'Dorado' },
  { id: 'cian', label: 'Cian' },
  { id: 'lima', label: 'Lima' },
  { id: 'coral', label: 'Coral' },
  { id: 'indigo', label: 'Índigo' },
  { id: 'cafe', label: 'Café' },
  { id: 'oscuro', label: 'Oscuro' },
]

export const themeHues = {
  verde: 156, azul: 218, violeta: 277, turquesa: 181, rosa: 330, naranja: 25, rojo: 0, dorado: 44,
  cian: 195, lima: 85, coral: 12, indigo: 245, cafe: 30, oscuro: 220,
}

export function isValidPhoto(photo) {
  if (typeof photo !== 'string' || photo.length > 500) return false
  if (/^\/api\/profile-photo\/[1-9]\d*\/[^/]+\/[a-f0-9-]{36}\.webp$/.test(photo)) return true
  try {
    const url = new URL(photo)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}
