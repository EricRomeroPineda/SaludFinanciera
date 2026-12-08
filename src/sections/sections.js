import timeCapsule from '../../cajaDelTiempo/frontend/section.js'
import storage from '../../almacenamiento/frontend/section.js'
import music from '../../spotyDeTemu/frontend/section.js'
import botany from '../../botanica/frontend/section.js'
import business from '../../gestionarNegocio/frontend/section.js'
import procrastination from '../../venceLaProcrastinacion/frontend/section.js'

export const upcomingSections = [timeCapsule, storage, music, botany, business, procrastination]
  .sort((left, right) => (right.available ? 2 : right.maintenance ? 1 : 0) -
    (left.available ? 2 : left.maintenance ? 1 : 0))
