import { session, signOut } from '@/stores/authStore'
import { OFFLINE_MESSAGE } from '@/stores/connectionStore'

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

function offlineError() {
  const error = new Error(OFFLINE_MESSAGE)
  error.kind = 'offline'
  return error
}

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export async function api(path, { timeoutMs = 15000, responseType = 'json', ...options } = {}) {
  // Sin internet no se intenta la petición: el mensaje es claro y no depende de qué falle detrás.
  if (isOffline()) throw offlineError()
  const requestToken = session.token
  const requestUser = session.user
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let reached = false

  try {
    const response = await fetch(BASE_URL + path, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(requestToken ? { Authorization: 'Bearer ' + requestToken } : {}),
        ...options.headers
      }
    })

    reached = true
    if (response.ok && responseType === 'blob') {
      return await response.blob()
    }

    const data = response.status === 204 ? null : await response.json().catch(() => null)

    if (!response.ok) {
      // El backend local respondió, pero el navegador perdió internet en el camino (Supabase, Gemini…).
      if (response.status >= 500 && isOffline()) throw offlineError()
      if (
        response.status === 401 &&
        requestToken &&
        session.token === requestToken &&
        session.user === requestUser
      ) {
        signOut()
      }

      const validation = data?.errors ? Object.values(data.errors).flat().join(' ') : ''
      const error = new Error(
        data?.message ||
          data?.mensaje ||
          validation ||
          (response.status === 401
            ? 'Inicia sesión para continuar.'
            : response.status === 404
              ? 'No se encontró el recurso.'
              : response.status === 429
                ? 'Hay demasiadas solicitudes. Intenta nuevamente en un momento.'
                : 'No se pudo completar la operación.')
      )
      error.status = response.status
      throw error
    }

    return data
  } catch (error) {
    if (error.kind === 'offline') throw error
    if (isOffline() && (error.name === 'AbortError' || error instanceof TypeError)) throw offlineError()
    if (error.name === 'AbortError') {
      const late = new Error('No pudimos conectar a tiempo. Verifica tu conexión e inténtalo otra vez.')
      late.kind = 'timeout'
      throw late
    }
    if (error instanceof TypeError && !reached) {
      const offline = new Error('No pudimos conectar con el servidor. Verifica tu conexión e inténtalo otra vez.')
      offline.kind = 'network'
      throw offline
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function get(path, options = {}) {
  return api(path, { ...options, method: 'GET' })
}

export function post(path, body, options = {}) {
  return api(path, { ...options, method: 'POST', body: JSON.stringify(body) })
}

export function put(path, body, options = {}) {
  return api(path, { ...options, method: 'PUT', body: JSON.stringify(body) })
}

export function del(path, options = {}) {
  return api(path, { ...options, method: 'DELETE' })
}
