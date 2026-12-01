export function movementRowType(item) {
  if (item.archivedFamily || item.recipientUserId || item.loanId || item.planId
    || (item.originAccountId && item.destinationAccountId)) return 'transfer'
  return item.originAccountId ? 'expense' : 'income'
}

export function movementLabel(item) {
  if (item.archivedFamily) return 'Transferencia familiar · Historial conservado'
  if (item.recipientUserId) return 'Transferencia familiar'
  if (item.loanId) return `${item.loanKind === 'desembolso' ? 'Préstamo inicial' : 'Abono a préstamo'} · ${item.loanName || 'Préstamo'}`
  if (item.planId) return 'Ahorro'
  return item.originAccountId && item.destinationAccountId ? 'Transferencia' : item.originAccountId ? 'Gasto' : 'Ingreso'
}

export function movementOrigin(item) {
  return item.originAccount || (item.loanId && item.destinationAccountId ? `Préstamo · ${item.loanName}` : '—')
}

export function movementDestination(item) {
  return item.destinationAccount || (item.planId ? `Plan · ${item.planName || 'Plan futuro'}`
    : item.loanId && item.originAccountId ? `Préstamo · ${item.loanName}` : '—')
}
