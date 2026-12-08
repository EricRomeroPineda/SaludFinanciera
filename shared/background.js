export const backgroundModes = {
  mosaic: { label: 'Mosaico', size: '320px auto', repeat: 'repeat', position: 'left top' },
  centered: { label: 'Centrado', size: 'auto', repeat: 'no-repeat', position: 'center' },
  stretched: { label: 'Extendido', size: 'cover', repeat: 'no-repeat', position: 'center' },
}

export const backgroundSections = {
  menu: 'Menú principal', finance: 'Salud Financiera', profile: 'Mi perfil',
  'time-capsule': 'Caja del tiempo', storage: 'Almacenamiento', music: 'Spoty de Temu',
  botany: 'Botánica', business: 'Gestionar tu negocio', procrastination: 'Ajo Momentum',
  'user-management': 'Gestión de cuentas', 'card-catalog': 'Catálogo de tarjetas',
  'momentum-store-admin': 'Administración de Ajo Momentum',
}

export function isBackgroundPhoto(photo) {
  return typeof photo === 'string' && /^\/api\/background-photo\/[1-9]\d*\/[a-z0-9@._+%!-]+\/[a-f0-9-]{36}\.webp$/i.test(photo)
}
