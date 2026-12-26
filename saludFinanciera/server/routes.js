import { handleSubscriptionRoute } from '../suscripciones/routes.js'
import { handleCalendarWhatsAppRoute } from './calendar-whatsapp.js'
import { handleLoanWhatsAppNotificationRoute } from './loan-whatsapp-notification.js'
import {
  createAccount,
  confirmAccountPayment,
  deleteAccount,
  getDashboardData,
  updateAccount,
  updateAccountPaymentAmount,
} from './dashboard.js'
import { deleteMovement, getRelatedMovements, saveMovement } from './movements.js'
import {
  createPlan,
  deletePlan,
  updatePlan,
} from './modules.js'
import { getCalendarData } from './calendar.js'
import { createCategory, deleteCategory, updateCategory } from './categories.js'
import { getFamilyTransferAccounts, getFamilyView } from './family-view.js'
import { createLoan, deleteLoan, getLoans, updateLoan } from './loans.js'
import { getMonthlyClose } from './monthly-close.js'
import { getFamily } from '../../server/family.js'

export async function handleFinanceRoute(request, response, url, { getUserId, readJson, sendJson }) {
  const route = `${request.method} ${url.pathname}`
  const view = url.searchParams.get('view')
  if (view && !['individual', 'family'].includes(view)) {
    throw Object.assign(new Error('Selecciona una vista válida.'), { statusCode: 400 })
  }
  if (route === 'GET /api/finance/monthly-close') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const period = url.searchParams.get('period')
    const scope = url.searchParams.get('scope') || 'month'
    if (view === 'family') {
      const { family } = await getFamily(userId)
      if (!family) throw Object.assign(new Error('Ya no perteneces a una familia.'), { statusCode: 403 })
      const members = []
      for (const member of family.members) {
        members.push({ name: member.name, ...(await getMonthlyClose(member.id, period, undefined, scope)) })
      }
      sendJson(response, 200, { period, status: 'family', members })
    } else sendJson(response, 200, await getMonthlyClose(userId, period, undefined, scope))
    return true
  }
  if (view === 'family') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    if (request.method !== 'GET') {
      throw Object.assign(new Error('La vista familiar es de solo consulta. Cambia a Individual para registrar o editar.'), { statusCode: 403 })
    }
    const resource = { '/api/dashboard': 'dashboard', '/api/calendar': 'calendar',
      '/api/subscriptions': 'subscriptions', '/api/movements': 'movements', '/api/loans': 'loans' }[url.pathname]
    if (!resource) return false
    sendJson(response, 200, await getFamilyView(userId, resource, url))
    return true
  }
  if (await handleCalendarWhatsAppRoute(request, response, url, { getUserId, readJson, sendJson })) return true
  if (await handleLoanWhatsAppNotificationRoute(request, response, url, { getUserId, readJson, sendJson })) return true
  if (await handleSubscriptionRoute(request, response, url, { getUserId, readJson, sendJson })) return true
  if (route === 'GET /api/family-transfer-accounts') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, await getFamilyTransferAccounts(userId))
    return true
  }
  if (url.pathname === '/api/loans' && ['GET', 'POST'].includes(request.method)) {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, request.method === 'POST' ? 201 : 200, request.method === 'POST'
      ? await createLoan(userId, await readJson(request)) : { loans: await getLoans(userId) })
    return true
  }
  const loanRoute = /^\/api\/loans\/(\d+)$/.exec(url.pathname)
  if (loanRoute && ['PUT', 'DELETE'].includes(request.method)) {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const id = Number(loanRoute[1])
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw Object.assign(new Error('El préstamo no es válido.'), { statusCode: 400 })
    }
    sendJson(response, 200, request.method === 'PUT'
      ? await updateLoan(userId, id, await readJson(request)) : await deleteLoan(userId, id))
    return true
  }
  if (route === 'GET /api/dashboard') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, await getDashboardData(userId))
    return true
  }

  if (route === 'GET /api/calendar') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const month = url.searchParams.get('month') || ''
    sendJson(response, 200, await getCalendarData(userId, month, url.searchParams.get('scope') || 'month'))
    return true
  }

  if (route === 'POST /api/categories') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 201, await createCategory(userId, await readJson(request)))
    return true
  }

  const categoryRoute = /^\/api\/categories\/(\d+)$/.exec(url.pathname)
  if (categoryRoute && ['PUT', 'DELETE'].includes(request.method)) {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const id = Number(categoryRoute[1])
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw Object.assign(new Error('La categoría no es válida.'), { statusCode: 400 })
    }
    sendJson(response, 200, request.method === 'PUT'
      ? await updateCategory(userId, id, await readJson(request))
      : await deleteCategory(userId, id))
    return true
  }

  if (route === 'POST /api/accounts') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const account = await createAccount(userId, await readJson(request))
    sendJson(response, 201, account)
    return true
  }

  const paymentRoute = /^\/api\/accounts\/(\d+)\/payment-confirmation$/.exec(url.pathname)
  if (paymentRoute && request.method === 'PUT') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const id = Number(paymentRoute[1])
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw Object.assign(new Error('La cuenta no es válida.'), { statusCode: 400 })
    }
    sendJson(response, 200, await confirmAccountPayment(userId, id, await readJson(request)))
    return true
  }

  const paymentAmountRoute = /^\/api\/accounts\/(\d+)\/payment-amount$/.exec(url.pathname)
  if (paymentAmountRoute && request.method === 'PUT') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const id = Number(paymentAmountRoute[1])
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw Object.assign(new Error('La cuenta no es válida.'), { statusCode: 400 })
    }
    sendJson(response, 200, await updateAccountPaymentAmount(userId, id, await readJson(request)))
    return true
  }

  const accountRoute = /^\/api\/accounts\/(\d+)$/.exec(url.pathname)
  if (accountRoute && ['PUT', 'DELETE'].includes(request.method)) {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const id = Number(accountRoute[1])
    if (!Number.isSafeInteger(id) || id <= 0) {
      const error = new Error('La cuenta no es válida.')
      error.statusCode = 400
      throw error
    }

    const result = request.method === 'PUT'
      ? await updateAccount(userId, id, await readJson(request))
      : await deleteAccount(userId, id)
    sendJson(response, 200, result)
    return true
  }

  if (route === 'POST /api/plans') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 201, await createPlan(userId, await readJson(request)))
    return true
  }

  const planRoute = /^\/api\/plans\/(\d+)$/.exec(url.pathname)
  if (planRoute && ['PUT', 'DELETE'].includes(request.method)) {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const id = Number(planRoute[1])
    const result = request.method === 'PUT'
      ? await updatePlan(userId, id, await readJson(request))
      : await deletePlan(userId, id)
    sendJson(response, 200, result)
    return true
  }

  if (route === 'GET /api/movements') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, await getRelatedMovements(
      userId, url.searchParams.get('relation'), url.searchParams.get('id'),
    ))
    return true
  }

  if (request.method === 'POST' && url.pathname === '/api/movements') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 201, await saveMovement(userId, await readJson(request)))
    return true
  }

  const movementRoute = /^\/api\/movements\/(\d+)$/.exec(url.pathname)
  if (movementRoute && ['PUT', 'DELETE'].includes(request.method)) {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const movementId = Number(movementRoute[1])
    if (!Number.isSafeInteger(movementId) || movementId <= 0) {
      const error = new Error('El movimiento no es válido.')
      error.statusCode = 400
      throw error
    }

    if (request.method === 'PUT') {
      sendJson(response, 200, await saveMovement(userId, await readJson(request), movementId))
    } else {
      sendJson(response, 200, await deleteMovement(userId, movementId))
    }
    return true
  }

  return false
}
