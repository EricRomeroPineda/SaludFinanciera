export const loanWhatsAppTemplates = {
  me_deben: 'Hola {persona}, te recuerdo que la fecha de compromiso de tu préstamo es {fecha}. El saldo pendiente es {saldo}. ¿Podrías confirmar tu pago? Gracias.',
  debo: 'Hola {persona}, te escribo sobre el pago que tengo pendiente contigo por {saldo}, con fecha de compromiso {fecha}. Quisiera coordinar el pago. Gracias.',
}

export function normalizeWhatsAppPhone(value) {
  if (typeof value !== 'string' || !/^\+?[\d ()-]+$/.test(value.trim())) return null
  const phone = value.trim().replace(/[+ ()-]/g, '')
  return /^[1-9]\d{7,14}$/.test(phone) ? phone : null
}

export function loanWhatsAppMessage(loan, template = loan.whatsAppMessage) {
  const values = {
    persona: loan.name || '',
    fecha: loan.commitmentDate || '',
    saldo: new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(loan.remaining ?? loan.principal ?? 0)),
  }
  return (template || loanWhatsAppTemplates[loan.type] || '').replace(/\{(persona|fecha|saldo)\}/g, (_, key) => values[key])
}

export function loanWhatsAppUrl(loan) {
  const phone = normalizeWhatsAppPhone(loan.whatsAppPhone)
  if (!phone || !Number(loan.communicationEnabled)) throw new Error('Configura un número internacional válido para comunicarte por WhatsApp.')
  return `https://wa.me/${phone}?text=${encodeURIComponent(loanWhatsAppMessage(loan))}`
}
