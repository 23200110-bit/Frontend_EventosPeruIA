<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EventCard from '@/components/events/EventCard.vue'
import { eventService } from '@/services/eventService'
import { ticketService } from '@/services/ticketService'
import { session } from '@/stores/authStore'
import { date } from '@/utils/formatters'

const route = useRoute()
const router = useRouter()

const eventId = Number(route.params.eventoId)
const event = ref(null)
const sameCategoryEvents = ref([])
const ticketInfo = ref(null)
const alreadyReviewed = ref(false)
const busy = ref(true)
const submitting = ref(false)
const error = ref('')
const success = ref('')

const form = reactive({
  ticketId: String(route.query.ticketId || ''),
  rating: 5,
  comment: ''
})

const ratingLabels = {
  1: 'Muy malo',
  2: 'Malo',
  3: 'Regular',
  4: 'Muy bueno',
  5: 'Excelente'
}

const ratingText = computed(() => ratingLabels[form.rating] || '')

const currentUserId = computed(() => Number(session.user?.userId || session.user?.id || 0))

// Exige el estado real 'Finalizado' en el servidor (alineado con fn_validar_resena)
const isFinished = computed(() => {
  if (!event.value) return false
  return String(event.value.status || '').toLowerCase() === 'finalizado'
})

async function loadSameCategoryEvents(detail) {
  try {
    let catId = detail?.categoryId ?? null
    if (!catId && detail?.category) {
      const cats = await eventService.getCategories().catch(() => [])
      const match = (Array.isArray(cats) ? cats : []).find(
        (c) => String(c.name || '').trim().toLowerCase() === String(detail.category).trim().toLowerCase()
      )
      catId = match?.id ?? null
    }

    const res = await eventService.searchEvents({
      page: 1,
      pageSize: 8,
      filter: catId ? { categoryId: catId } : {}
    })
    const list = Array.isArray(res) ? res : res?.items || []
    sameCategoryEvents.value = list
      .filter((e) => {
        if (Number(e.id) === eventId) return false
        if (catId && e.categoryId) return Number(e.categoryId) === Number(catId)
        if (detail?.category && e.category) {
          return String(e.category).trim().toLowerCase() === String(detail.category).trim().toLowerCase()
        }
        return true
      })
      .slice(0, 3)
  } catch {
    sameCategoryEvents.value = []
  }
}

async function load() {
  busy.value = true
  error.value = ''
  alreadyReviewed.value = false
  try {
    const [detail, myTickets, reviewSummary] = await Promise.all([
      eventService.getEventById(eventId),
      ticketService.getMyTickets(),
      eventService.getEventReviews(eventId).catch(() => null)
    ])
    event.value = detail
    void loadSameCategoryEvents(detail)

    if (currentUserId.value && reviewSummary?.reviews?.length) {
      alreadyReviewed.value = reviewSummary.reviews.some(
        (r) => Number(r.userId) === currentUserId.value
      )
    }

    const found = (myTickets || []).find(
      (t) =>
        (form.ticketId && (t.entradaId === form.ticketId || t.ticketId === form.ticketId)) ||
        (Number(t.eventoId ?? t.eventId) === eventId &&
          (t.estado || t.status || '').toLowerCase() === 'utilizada')
    )

    if (found) {
      ticketInfo.value = found
      form.ticketId = found.entradaId || found.ticketId
    } else if (!form.ticketId && !alreadyReviewed.value) {
      error.value = 'No se encontró una entrada utilizada para este evento en tu cuenta.'
    }
  } catch (e) {
    error.value = e.message || 'No se pudo cargar la información del evento.'
  } finally {
    busy.value = false
  }
}

async function submitReview() {
  error.value = ''
  success.value = ''

  if (!form.ticketId || alreadyReviewed.value || !isFinished.value) {
    error.value = 'No es posible registrar la reseña en este momento.'
    return
  }

  submitting.value = true
  try {
    await eventService.createReview(eventId, {
      ticketId: form.ticketId,
      rating: form.rating,
      comment: form.comment.trim() || null
    })
    alreadyReviewed.value = true
    success.value = '¡Gracias! Tu reseña ha sido publicada correctamente.'
    setTimeout(() => {
      router.push({ path: `/evento/${eventId}`, hash: '#resenas' })
    }, 1100)
  } catch (e) {
    const rawMsg = e?.data?.message || e?.response?.data?.message || e.message || ''
    if (rawMsg.includes('must be finished') || rawMsg.includes('EP041')) {
      error.value = 'El evento aún figura como activo en el servidor (debe estar Finalizado para reseñar).'
    } else if (rawMsg.includes('already has an active review')) {
      alreadyReviewed.value = true
      error.value = 'Ya tienes una reseña activa registrada para este evento.'
    } else if (rawMsg.includes('used a valid ticket')) {
      error.value = 'Solo el titular de una entrada utilizada puede reseñar este evento.'
    } else {
      error.value = rawMsg || 'No se pudo registrar tu reseña.'
    }
  } finally {
    submitting.value = false
  }
}

onMounted(load)
</script>

<template>
  <q-page class="container" style="max-width: 920px;">
    <router-link to="/entradas" class="back-link">← Volver a mis entradas</router-link>

    <div class="eyebrow">CALIFICAR EXPERIENCIA · HU-13</div>
    <h1 class="page-heading" style="margin-bottom: 6px;">Reseñar evento</h1>
    <p class="muted" style="margin-bottom: 24px;">
      Comparte tu opinión con otros asistentes sobre el evento al que asististe.
    </p>

    <div v-if="busy" class="empty">
      <q-spinner color="primary" size="28px" />
      <p>Cargando datos del evento…</p>
    </div>

    <template v-else-if="event">
      <!-- Resumen compacto del evento y entrada verificada -->
      <div class="surface" style="margin-bottom: 20px;">
        <div
          style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;"
        >
          <div>
            <q-badge color="primary">{{ event.category }}</q-badge>
            <h2 style="font-size: 20px; font-weight: 700; margin: 8px 0 4px;">
              {{ event.name }}
            </h2>
            <p class="muted" style="margin: 0; font-size: 13.5px;">
              {{ date(event.startDate) }}<template v-if="event.endDate"> — {{ date(event.endDate) }}</template>
              · {{ event.venue }} ({{ event.city }})
            </p>
          </div>

          <span v-if="ticketInfo?.codigoCorto" class="verified-pill">
            ✓ Entrada verificada · {{ ticketInfo.codigoCorto }}
          </span>
        </div>
      </div>

      <!-- Caso 1: Ya publicó una reseña activa -->
      <section v-if="alreadyReviewed" class="surface" style="text-align: center; padding: 32px 24px;">
        <q-icon name="check_circle" color="positive" size="42px" />
        <h2 style="font-size: 20px; font-weight: 800; margin: 12px 0 6px;">
          Ya calificaste este evento
        </h2>
        <p class="muted" style="max-width: 440px; margin: 0 auto 20px;">
          Solo se permite una reseña activa por asistente. Puedes revisar tu publicación junto a las opiniones de la comunidad.
        </p>
        <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
          <q-btn
            unelevated
            no-caps
            color="primary"
            icon="visibility"
            label="Ver mi reseña en el evento"
            :to="{ path: `/evento/${eventId}`, hash: '#resenas' }"
          />
          <q-btn outline no-caps color="primary" label="Volver a mis entradas" to="/entradas" />
        </div>
      </section>

      <!-- Caso 2: El evento aún no figura como Finalizado en el servidor -->
      <q-banner v-else-if="!isFinished" class="error" role="alert" style="margin-bottom: 16px;">
        Este evento aún figura como activo ({{ event.status }}) en el servidor. Podrás publicar tu reseña una vez que el evento haya finalizado.
      </q-banner>

      <!-- Caso 3: No tiene entrada utilizada -->
      <q-banner v-else-if="!form.ticketId" class="error" role="alert" style="margin-bottom: 16px;">
        {{ error || 'Solo los asistentes con entrada utilizada en este evento pueden publicar una reseña.' }}
      </q-banner>

      <!-- Caso 4: Formulario habilitado -->
      <section v-else class="surface">
        <q-form class="form-stack" @submit.prevent="submitReview">
          <div>
            <label style="display: block; font-weight: 700; margin-bottom: 6px;">
              1. ¿Cómo calificarías tu experiencia?
            </label>
            <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
              <q-rating
                v-model="form.rating"
                :max="5"
                size="36px"
                color="amber-8"
                icon="star_border"
                icon-selected="star"
              />
              <span class="rating-label">{{ form.rating }} / 5 · {{ ratingText }}</span>
            </div>
          </div>

          <div>
            <label style="display: block; font-weight: 700; margin-bottom: 6px;">
              2. Cuéntanos tu experiencia (opcional)
            </label>
            <q-input
              v-model="form.comment"
              outlined
              type="textarea"
              rows="4"
              placeholder="¿Qué te pareció la organización, el lugar, el sonido o el contenido del evento?"
              maxlength="1000"
              counter
            />
          </div>

          <q-banner v-if="error" class="error" role="alert">{{ error }}</q-banner>
          <q-banner v-if="success" class="success" role="status">{{ success }}</q-banner>

          <div style="display: flex; gap: 12px; justify-content: flex-end; flex-wrap: wrap;">
            <q-btn
              flat
              no-caps
              color="grey-6"
              label="Cancelar"
              to="/entradas"
              :disable="submitting"
            />
            <q-btn
              type="submit"
              unelevated
              no-caps
              color="primary"
              icon="send"
              label="Publicar reseña"
              :loading="submitting"
            />
          </div>
        </q-form>
      </section>

      <!-- Recomendaciones filtradas estrictamente por la misma categoría -->
      <section v-if="sameCategoryEvents.length" style="margin-top: 38px;">
        <div class="eyebrow">MISMA CATEGORÍA · {{ event.category }}</div>
        <h2 style="font-size: 20px; font-weight: 800; margin: 4px 0 16px;">
          Más eventos de {{ event.category }} que podrían interesarte
        </h2>
        <div class="event-grid">
          <EventCard
            v-for="(ev, idx) in sameCategoryEvents"
            :key="ev.id"
            :event="ev"
            :index="idx"
          />
        </div>
      </section>
    </template>
  </q-page>
</template>

<style scoped>
.verified-pill {
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.35);
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  font-family: monospace;
}

.rating-label {
  background: rgba(245, 158, 11, 0.15);
  color: #fbbf24;
  border: 1px solid rgba(245, 158, 11, 0.35);
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
}
</style>