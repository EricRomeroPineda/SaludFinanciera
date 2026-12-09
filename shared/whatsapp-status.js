export function whatsAppStatus(status, receipt) {
  if (status === 'fallido') return { label: 'Fallido', marks: '!', read: false }
  if (status === 'pendiente') return { label: 'Sin confirmación', marks: '◷', read: false }
  if (status !== 'enviado') return { label: 'Sin aviso para este compromiso', marks: '', read: false }
  if (Number(receipt) >= 3) return { label: 'Leído', marks: '✓✓', read: true }
  if (Number(receipt) >= 2) return { label: 'Entregado', marks: '✓✓', read: false }
  return { label: 'Enviado · Lectura no confirmada', marks: '✓', read: false }
}
