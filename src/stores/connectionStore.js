import { reactive } from 'vue'

// Estado de la conexión del navegador. "reloadKey" cambia al reconectarse para recargar la pantalla actual.
export const connection = reactive({
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  reloadKey: 0
})

export const OFFLINE_MESSAGE = 'Sin conexión a internet. Revisa tu wifi o tus datos.'

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => {
    connection.online = false
  })
  window.addEventListener('online', () => {
    const wasOffline = !connection.online
    connection.online = true
    if (wasOffline) connection.reloadKey++
  })
}
