import { ref, shallowRef, watch } from 'vue'
import { eventService } from '@/services/eventService'

const LAST_EVENT_KEY = 'eventosperuia.ultimo-evento-destacado'
const SHOWN_KEY = 'eventosperuia.anuncio-mostrado'

function wasShownThisVisit() {
  try {
    return sessionStorage.getItem(SHOWN_KEY) === '1'
  } catch {
    return false
  }
}

function markShownThisVisit() {
  try {
    sessionStorage.setItem(SHOWN_KEY, '1')
  } catch {
    // Si el navegador bloquea sessionStorage, se limita a una vez por carga.
  }
}

function getLastEventId() {
  try {
    return localStorage.getItem(LAST_EVENT_KEY)
  } catch {
    return null
  }
}

function saveLastEventId(id) {
  try {
    localStorage.setItem(LAST_EVENT_KEY, String(id))
  } catch {
    // El anuncio puede mostrarse aunque el navegador bloquee la rotación persistente.
  }
}

export function useFeaturedEvent(route) {
  const featuredEvent = shallowRef(null)
  const showFeaturedEvent = ref(false)
  let attempted = false

  watch(
    () => route.name,
    async (routeName, _previousRouteName, onCleanup) => {
      if (routeName !== 'home') {
        showFeaturedEvent.value = false
        return
      }

      if (attempted || wasShownThisVisit()) return
      attempted = true

      let stillOnHome = true
      onCleanup(() => {
        stillOnHome = false
      })

      try {
        const events = await eventService.searchEvents({
          page: 1,
          pageSize: 20
        })

        if (!stillOnHome) return

        const candidates = events.filter(
          (event) => event.imageUrl?.trim() && event.availableSpots > 0
        )

        if (!candidates.length) return

        const lastId = getLastEventId()
        const lastIndex = candidates.findIndex(
          (event) => String(event.id) === lastId
        )
        const nextEvent = candidates[(lastIndex + 1) % candidates.length]

        featuredEvent.value = nextEvent
        markShownThisVisit()
        saveLastEventId(nextEvent.id)
        showFeaturedEvent.value = true
      } catch {
        // Inicio conserva su propio manejo de errores del catálogo.
      }
    },
    { immediate: true }
  )

  return { featuredEvent, showFeaturedEvent }
}
