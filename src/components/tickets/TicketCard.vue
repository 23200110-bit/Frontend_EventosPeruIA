<script setup>
import { computed } from 'vue'
import { date, money } from '@/utils/formatters'
import { getTicketStatusMeta } from '@/utils/ticketHelpers'

const props = defineProps({
  ticket: {
    type: Object,
    required: true
  },
  loading: {
    type: Boolean,
    default: false
  },
  alreadyReviewed: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['select'])

const statusMeta = computed(() => getTicketStatusMeta(props.ticket.estado))
const isCanceled = computed(
  () => props.ticket.pendienteReembolso || statusMeta.value.key === 'anulada'
)
const isUsed = computed(() => statusMeta.value.key === 'utilizada')

// Comprueba el estado real del evento si el endpoint lo envía; si no, usa fechaFin o fechaEvento
const isEventFinished = computed(() => {
  const eventStatus = String(
    props.ticket.estadoEvento || props.ticket.eventoEstado || ''
  ).toLowerCase()
  if (eventStatus) return eventStatus === 'finalizado'

  const rawEnd = props.ticket.fechaFin || props.ticket.fechaEvento
  if (!rawEnd) return false
  return new Date(rawEnd) < new Date()
})

// Habilita el QR desde 2 horas antes del inicio del evento (sincronizado con apertura de puertas)
const canOpenQr = computed(() => {
  const rawStart = props.ticket.fechaEvento
  if (!rawStart) return true
  const startMs = new Date(rawStart).getTime()
  if (Number.isNaN(startMs)) return true
  const openDoorsTime = startMs - 2 * 60 * 60 * 1000
  return Date.now() >= openDoorsTime
})

const canWriteReview = computed(
  () => isUsed.value && isEventFinished.value && !props.alreadyReviewed
)
const showAlreadyReviewed = computed(
  () => isUsed.value && isEventFinished.value && props.alreadyReviewed
)
</script>

<template>
  <article class="ticket-card">
    <div class="ticket-card__cover">
      <img
        v-if="ticket.imagenUrl"
        :src="ticket.imagenUrl"
        :alt="ticket.nombreEvento"
        loading="lazy"
      />
      <div v-else class="ticket-card__fallback">
        <q-icon name="confirmation_number" size="34px" color="primary" />
      </div>
    </div>

    <div class="ticket-card__body">
      <div class="ticket-card__top">
        <div>
          <h3 class="ticket-card__title">{{ ticket.nombreEvento }}</h3>
          <div class="ticket-card__meta">
            <span>
              <q-icon name="calendar_today" size="14px" />
              {{ date(ticket.fechaEvento) }}<template v-if="ticket.fechaFin"> — {{ date(ticket.fechaFin) }}</template>
            </span>
            <span>
              <q-icon name="location_on" size="14px" />
              {{ ticket.ubicacion }}<template v-if="ticket.ciudad"> · {{ ticket.ciudad }}</template>
            </span>
            <span>
              <q-icon name="person" size="14px" />
              Titular: {{ ticket.nombreTitular }} · {{ money(ticket.precio, 'PEN') }}
            </span>
          </div>
        </div>

        <span class="ticket-badge" :class="statusMeta.badgeClass">
          <span class="ticket-badge__dot" />
          {{ ticket.estado || statusMeta.label }}
        </span>
      </div>

      <div v-if="isCanceled" class="ticket-card__alert">
        <q-icon name="info" size="16px" />
        <span>
          <strong>{{ ticket.pendienteReembolso ? 'Pendiente de reembolso' : 'Entrada anulada' }}</strong>
          <template v-if="ticket.motivoCancelacion"> · {{ ticket.motivoCancelacion }}</template>
        </span>
      </div>

      <div class="ticket-card__bottom">
        <span class="ticket-code">{{ ticket.codigoCorto }}</span>

        <div class="ticket-card__actions">
          <router-link :to="'/evento/' + ticket.eventoId">Ver evento</router-link>

          <q-btn
            v-if="canWriteReview"
            unelevated
            no-caps
            icon="star_rate"
            label="Reseñar evento"
            class="ticket-card__review-btn"
            :to="{
              path: '/resenar/' + ticket.eventoId,
              query: { ticketId: ticket.entradaId }
            }"
          />

          <q-btn
            v-else-if="showAlreadyReviewed"
            unelevated
            no-caps
            icon="check_circle"
            label="Ya reseñaste · Ver reseña"
            class="ticket-card__reviewed-btn"
            :to="{
              path: '/evento/' + ticket.eventoId,
              hash: '#resenas'
            }"
          />

          <span style="display: inline-block;">
            <q-btn
              unelevated
              no-caps
              icon="qr_code_2"
              :label="canOpenQr ? 'Ver entrada' : 'Disponible 2 h antes'"
              class="ticket-card__btn"
              :loading="loading"
              :disable="!canOpenQr || isCanceled"
              @click="emit('select', ticket)"
            />
            <q-tooltip v-if="!canOpenQr && !isCanceled">
              Podrás abrir y usar tu entrada QR desde 2 horas antes del evento ({{ date(ticket.fechaEvento) }}).
            </q-tooltip>
          </span>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.ticket-card {
  display: flex;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 18px;
  overflow: hidden;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.ticket-card:hover {
  transform: translateY(-2px);
  border-color: var(--brand);
  box-shadow: 0 12px 26px color-mix(in srgb, var(--text-primary) 8%, transparent);
}

.ticket-card__cover {
  width: 215px;
  min-height: 170px;
  flex-shrink: 0;
  background: var(--bg-tertiary);
}

.ticket-card__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.ticket-card__fallback {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  background: var(--wash);
}

.ticket-card__body {
  flex: 1;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
}

.ticket-card__top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.ticket-card__title {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--ink);
  margin: 0 0 8px;
}

.ticket-card__meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 13px;
  color: var(--muted-ink);
}

.ticket-card__meta span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ticket-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.ticket-badge__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}

.ticket-badge--valid {
  background: color-mix(in srgb, var(--success) 15%, transparent);
  color: color-mix(in srgb, var(--success) 50%, var(--text-primary));
}

.ticket-badge--used {
  background: color-mix(in srgb, var(--text-secondary) 10%, transparent);
  color: var(--text-secondary);
}

.ticket-badge--canceled {
  background: color-mix(in srgb, var(--danger) 15%, transparent);
  color: color-mix(in srgb, var(--danger) 50%, var(--text-primary));
}

.ticket-card__alert {
  display: flex;
  align-items: center;
  gap: 8px;
  background: color-mix(in srgb, var(--danger) 15%, transparent);
  color: color-mix(in srgb, var(--danger) 50%, var(--text-primary));
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 12.5px;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
}

.ticket-card__bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-top: 4px;
  flex-wrap: wrap;
}

.ticket-code {
  background: var(--bg-secondary);
  color: var(--text-primary);
  border: 1px solid var(--border-color);
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  font-family: monospace;
}

.ticket-card__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  font-weight: 700;
  flex-wrap: wrap;
}

.ticket-card__btn {
  background: color-mix(in srgb, var(--brand) 15%, transparent);
  color: var(--brand-text);
  border-radius: 999px;
  padding: 6px 16px;
  font-weight: 700;
  transition: all 0.2s ease;
}

.ticket-card__btn:hover {
  background: color-mix(in srgb, var(--brand) 25%, transparent);
}

.ticket-card__review-btn {
  background: color-mix(in srgb, var(--warning) 15%, transparent);
  color: color-mix(in srgb, var(--warning) 50%, var(--text-primary));
  border-radius: 999px;
  padding: 6px 16px;
  font-weight: 700;
  transition: all 0.2s ease;
}

.ticket-card__review-btn:hover {
  background: color-mix(in srgb, var(--warning) 25%, transparent);
}

.ticket-card__reviewed-btn {
  background: #e1f7ea;
  color: #157a44;
  border-radius: 999px;
  padding: 6px 16px;
  font-weight: 700;
}

@media (max-width: 640px) {
  .ticket-card {
    flex-direction: column;
  }

  .ticket-card__cover {
    width: 100%;
    height: 155px;
  }
}
</style>