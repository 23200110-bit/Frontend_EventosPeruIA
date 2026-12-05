<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { eventService } from '@/services/eventService'
import { money } from '@/utils/formatters'
import OrganizerEventCard from '@/components/organizer/OrganizerEventCard.vue'
import CancelEventDialog from '@/components/organizer/CancelEventDialog.vue'

const router = useRouter()
const events = ref([])
const busy = ref(true)
const error = ref('')
const successBanner = ref('')
const searchQuery = ref('')
const activeTab = ref('Todos')

const cancelDialogOpen = ref(false)
const eventToCancel = ref(null)

const TABS = [
  'Todos',
  'Borrador',
  'Pendiente de revisión',
  'No aprobado',
  'Publicado',
  'Finalizado',
  'Cancelado'
]

function isEventConcluded(ev) {
  const st = (ev.estado || '').toLowerCase()
  if (st.includes('final')) return true
  if (st.includes('cancel') || st.includes('borrador')) return false
  const rawEnd = ev.fechaFin || ev.fechaInicio
  if (!rawEnd) return false
  const endDate = new Date(rawEnd)
  return !Number.isNaN(endDate.getTime()) && endDate < new Date()
}

function isPendingReview(ev) {
  if (isEventConcluded(ev)) return false
  const st = (ev.estado || '').toLowerCase()
  const mod = (ev.estadoModeracion || '').toLowerCase()
  return st.includes('public') && mod === 'pendienterevision'
}

// Rechazado, suspendido o retirado por el administrador.
function isBlocked(ev) {
  if (isEventConcluded(ev)) return false
  const st = (ev.estado || '').toLowerCase()
  const mod = (ev.estadoModeracion || '').toLowerCase()
  return st.includes('public') && ['rechazado', 'suspendido', 'retirado'].includes(mod)
}

const kpis = computed(() => {
  const total = events.value.length
  const published = events.value.filter(
    (e) =>
      (e.estado || '').toLowerCase().includes('public') &&
      !isPendingReview(e) &&
      !isBlocked(e) &&
      !isEventConcluded(e)
  ).length
  const ticketsSold = events.value.reduce(
    (acc, e) => acc + Number(e.ticketsVendidos ?? 0),
    0
  )
  const revenue = events.value.reduce(
    (acc, e) => acc + Number(e.ingresosTotales ?? 0),
    0
  )
  return { total, published, ticketsSold, revenue }
})

const tabCounts = computed(() => ({
  Todos: events.value.length,
  Borrador: events.value.filter((e) => (e.estado || '').toLowerCase().includes('borrador')).length,
  'Pendiente de revisión': events.value.filter((e) => isPendingReview(e)).length,
  'No aprobado': events.value.filter((e) => isBlocked(e)).length,
  Publicado: events.value.filter(
    (e) =>
      (e.estado || '').toLowerCase().includes('public') &&
      !isPendingReview(e) &&
      !isBlocked(e) &&
      !isEventConcluded(e)
  ).length,
  Finalizado: events.value.filter((e) => isEventConcluded(e)).length,
  Cancelado: events.value.filter((e) => (e.estado || '').toLowerCase().includes('cancel')).length
}))

const filteredEvents = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return events.value.filter((ev) => {
    const matchesText =
      !q ||
      (ev.nombre || '').toLowerCase().includes(q) ||
      (ev.ciudad || '').toLowerCase().includes(q)

    const st = (ev.estado || '').toLowerCase()
    const pending = isPendingReview(ev)
    const blocked = isBlocked(ev)
    const concluded = isEventConcluded(ev)

    const matchesTab =
      activeTab.value === 'Todos' ||
      (activeTab.value === 'Borrador' && st.includes('borrador')) ||
      (activeTab.value === 'Pendiente de revisión' && pending) ||
      (activeTab.value === 'No aprobado' && blocked) ||
      (activeTab.value === 'Publicado' && st.includes('public') && !pending && !blocked && !concluded) ||
      (activeTab.value === 'Finalizado' && concluded) ||
      (activeTab.value === 'Cancelado' && st.includes('cancel'))

    return matchesText && matchesTab
  })
})

function openCancelModal(ev) {
  eventToCancel.value = ev
  cancelDialogOpen.value = true
}

async function handleEventCanceled() {
  successBanner.value =
    'El evento ha sido cancelado correctamente y se notificó a los asistentes afectados.'
  await loadMyEvents()
}

async function loadMyEvents() {
  busy.value = true
  error.value = ''
  try {
    const list = await eventService.getMyEvents()
    events.value = Array.isArray(list) ? list : list?.items || []
  } catch (e) {
    error.value = e.message || 'No se pudieron cargar tus eventos.'
  } finally {
    busy.value = false
  }
}

onMounted(loadMyEvents)
</script>

<template>
  <q-page class="container">
    <div style="display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 24px;">
      <div>
        <div class="eyebrow">PANEL DE ORGANIZADOR</div>
        <h1 class="page-heading" style="margin-bottom: 4px;">Mis eventos</h1>
        <p class="muted" style="margin: 0;">Gestiona todos tus eventos en un solo lugar</p>
      </div>

      <div class="row items-center q-gutter-sm">
        <q-btn
          outline
          rounded
          no-caps
          color="white"
          icon="bar_chart"
          label="Reportes de ventas"
          :to="{ name: 'organizer-reports' }"
        />
        <q-btn
          unelevated
          rounded
          no-caps
          color="primary"
          icon="add"
          label="Crear evento"
          style="padding: 10px 22px; font-weight: 600;"
          @click="router.push('/organizador/crear-evento')"
        />
      </div>
    </div>

    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-bottom: 24px;">
      <div class="surface" style="border-radius: 16px; padding: 18px;">
        <q-icon name="festival" color="primary" size="26px" />
        <div class="kpi-value kpi-value--brand">
          {{ kpis.total }}
        </div>
        <div class="muted">Eventos totales</div>
      </div>

      <div class="surface" style="border-radius: 16px; padding: 18px;">
        <q-icon name="check_circle" color="positive" size="26px" />
        <div class="kpi-value kpi-value--success">
          {{ kpis.published }}
        </div>
        <div class="muted">Publicados activos</div>
      </div>

      <div class="surface" style="border-radius: 16px; padding: 18px;">
        <q-icon name="confirmation_number" color="amber-8" size="26px" />
        <div class="kpi-value kpi-value--warning">
          {{ kpis.ticketsSold }}
        </div>
        <div class="muted">Entradas vendidas</div>
      </div>

      <div class="surface" style="border-radius: 16px; padding: 18px;">
        <q-icon name="payments" color="orange-8" size="26px" />
        <div class="kpi-value kpi-value--warning">
          {{ money(kpis.revenue) }}
        </div>
        <div class="muted">Ingresos totales</div>
      </div>
    </div>

    <div style="display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 20px;">
      <q-input
        v-model="searchQuery"
        outlined
        dense
        rounded
        placeholder="Buscar por nombre o ciudad..."
        style="min-width: 240px; flex: 1; max-width: 340px;"
      >
        <template #prepend>
          <q-icon name="search" />
        </template>
      </q-input>

      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
        <q-btn
          v-for="tab in TABS"
          :key="tab"
          rounded
          no-caps
          :unelevated="activeTab === tab"
          :flat="activeTab !== tab"
          :color="activeTab === tab ? 'primary' : undefined"
          :class="{ 'tab-pill--idle': activeTab !== tab }"
          :label="`${tab} (${tabCounts[tab]})`"
          @click="activeTab = tab"
        />
      </div>
    </div>

    <q-banner v-if="error" class="error" role="alert" style="margin-bottom: 16px;">
      {{ error }}
    </q-banner>

    <q-banner
      v-if="successBanner"
      rounded
      class="bg-positive text-white"
      style="margin-bottom: 16px;"
    >
      {{ successBanner }}
    </q-banner>

    <div v-if="busy" class="empty">
      <q-spinner color="primary" size="28px" /> Cargando tus eventos...
    </div>

    <div v-else-if="!filteredEvents.length" class="empty">
      No tienes eventos registrados en esta vista. Haz clic en <strong>+ Crear evento</strong> para publicar el primero.
    </div>

    <div v-else style="display: grid; gap: 16px; width: 100%;">
      <OrganizerEventCard
        v-for="ev in filteredEvents"
        :key="ev.eventoId"
        :event="ev"
        @view="(item) => router.push(`/evento/${item.eventoId}`)"
        @edit="(item) => router.push(`/organizador/editar-evento/${item.eventoId}`)"
        @attendees="(item) => router.push({ path: `/organizador/checkin/${item.eventoId}`, query: { name: item.nombre } })"
        @cancel="openCancelModal"
      />
    </div>

    <CancelEventDialog
      v-model="cancelDialogOpen"
      :event="eventToCancel"
      @canceled="handleEventCanceled"
    />
  </q-page>
</template>

<style scoped>
/* Pestañas sin seleccionar: legibles sobre el degradado en ambos temas */
.tab-pill--idle {
  color: var(--text-primary);
  background: color-mix(in srgb, var(--bg-primary) 70%, transparent);
}
.kpi-value {
  font-size: 1.7rem;
  font-weight: 700;
  margin-top: 8px;
}

.kpi-value--brand {
  color: var(--brand-text);
}

.kpi-value--success {
  color: color-mix(in srgb, var(--success) 60%, var(--text-primary));
}

.kpi-value--warning {
  color: color-mix(in srgb, var(--warning) 60%, var(--text-primary));
}
</style>