export const whatsAppCountries = [
  { code: 'MX', name: 'México', dial: '52' },
  { code: 'US', name: 'Estados Unidos', dial: '1' },
  { code: 'CA', name: 'Canadá', dial: '1' },
  { code: 'ES', name: 'España', dial: '34' },
  { code: 'AR', name: 'Argentina', dial: '54' },
  { code: 'BO', name: 'Bolivia', dial: '591' },
  { code: 'BR', name: 'Brasil', dial: '55' },
  { code: 'CL', name: 'Chile', dial: '56' },
  { code: 'CO', name: 'Colombia', dial: '57' },
  { code: 'CR', name: 'Costa Rica', dial: '506' },
  { code: 'CU', name: 'Cuba', dial: '53' },
  { code: 'DO', name: 'República Dominicana', dial: '1' },
  { code: 'EC', name: 'Ecuador', dial: '593' },
  { code: 'SV', name: 'El Salvador', dial: '503' },
  { code: 'GT', name: 'Guatemala', dial: '502' },
  { code: 'HN', name: 'Honduras', dial: '504' },
  { code: 'NI', name: 'Nicaragua', dial: '505' },
  { code: 'PA', name: 'Panamá', dial: '507' },
  { code: 'PY', name: 'Paraguay', dial: '595' },
  { code: 'PE', name: 'Perú', dial: '51' },
  { code: 'PR', name: 'Puerto Rico', dial: '1' },
  { code: 'UY', name: 'Uruguay', dial: '598' },
  { code: 'VE', name: 'Venezuela', dial: '58' },
  { code: 'DE', name: 'Alemania', dial: '49' },
  { code: 'FR', name: 'Francia', dial: '33' },
  { code: 'IT', name: 'Italia', dial: '39' },
  { code: 'GB', name: 'Reino Unido', dial: '44' },
]

export const calendarWhatsAppTypes = {
  card: { label: 'Pago de tarjeta', icon: '💳', template: 'Hoy es la fecha límite de pago de tu tarjeta «{nombre}».' },
  card_statement: { label: 'Corte de tarjeta', icon: '📅', template: 'Hoy es la fecha de corte de tu tarjeta «{nombre}».' },
  loan_receivable: { label: 'Deudores · Me deben', icon: '🤝', template: 'Hoy es la fecha de compromiso de «{nombre}», quien te debe.' },
  loan_payable: { label: 'Deudas · Yo debo', icon: '🤝', template: 'Hoy es tu fecha de compromiso de pago con «{nombre}».' },
  subscription: { label: 'Suscripciones y servicios', icon: '🔄', template: 'Hoy es el día de pago de tu servicio o suscripción «{nombre}».' },
  plan: { label: 'Aportación a plan', icon: '🎯', template: 'Hoy corresponde aportar a tu plan «{nombre}».' },
}

export function calendarWhatsAppTemplateError(template) {
  if (typeof template !== 'string' || !template.trim() || template.length > 500
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(template)) {
    return 'El mensaje debe tener entre 1 y 500 caracteres, sin caracteres de control.'
  }
  if (/[{}]/.test(template.replace(/\{(nombre|fecha)\}/g, ''))) {
    return 'Usa únicamente las variables {nombre} y {fecha}, con sus llaves completas.'
  }
  return null
}

export function renderCalendarWhatsAppMessage(type, template, name, date, details) {
  const definition = calendarWhatsAppTypes[type]
  const introduction = (template || definition.template).replace(/\{(nombre|fecha)\}/g,
    (_, key) => key === 'nombre' ? name : date)
  return ['🌟 *LIFEKIT* 🌟', `*${definition.icon} ${definition.label}*`, '', introduction, ...details,
    `📅 Fecha del evento: ${date}.`,
    '🔔 Salud financiera · Recordatorio. No registra ni realiza pagos.'].join('\n')
}

export function calendarWhatsAppTestMessage(type, template, date) {
  const names = { card: 'Tarjeta de ejemplo', card_statement: 'Tarjeta de ejemplo', loan_receivable: 'Ana (ejemplo)',
    loan_payable: 'Luis (ejemplo)', subscription: 'Internet (ejemplo)', plan: 'Vacaciones (ejemplo)' }
  const details = {
    card_statement: ['ℹ️ Revisa tu estado de cuenta y actualiza el pago para no generar intereses y la fecha límite de pago.',
      'ℹ️ La fecha de corte no es la fecha límite de pago. Este aviso no solicita un pago hoy.'],
    card: ['💰 Pago para no generar intereses: $1,500.00.', '✅ Abonos registrados: $300.00.', '💰 Pendiente por pagar: $1,200.00.', '🏦 Datos de depósito (ficticios, para copiar):', 'Banco de ejemplo · Cuenta 0000000000'],
    loan_receivable: ['💰 Importe original: $1,000.00.', '✅ Abonos registrados: $200.00.', '💰 Saldo pendiente: $800.00.', '🏦 Cuenta vinculada: Débito (ejemplo).'],
    loan_payable: ['💰 Importe original: $1,000.00.', '✅ Abonos registrados: $200.00.', '💰 Saldo pendiente: $800.00.', '🏦 Cuenta vinculada: Débito (ejemplo).'],
    subscription: ['💰 Importe: $500.00.', '🔄 Frecuencia: Mensual.', '🏦 Forma de pago: Automático (domiciliado).', '🏦 Datos de depósito (ficticios, para copiar):', 'Referencia de ejemplo 0000000000'],
    plan: ['💰 Aportación prevista: $200.00.', '🎯 Meta: $5,000.00.', '✅ Ahorro registrado: $1,000.00.', '💰 Pendiente de la meta: $4,000.00.'],
  }
  return `🧪 PRUEBA · Datos ficticios, no es un evento real.\n${renderCalendarWhatsAppMessage(type, template, names[type], date, details[type])}`
}
