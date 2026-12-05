<script setup>
import '@/assets/styles/panel-theme.css'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { eventService } from '@/services/eventService'
import { date } from '@/utils/formatters'

const route = useRoute()
const router = useRouter()

const events = ref([])
const selectedId = ref(null)
const eventDetail = ref(null)
const loadingEvents = ref(true)
const eventsError = ref('')

const summary = ref(null)
const rows = ref([])
const loading = ref(false)
const error = ref('')
const search = ref('')
const status = ref('')
const pagination = ref({ page: 1, rowsPerPage: 20, rowsNumber: 0 })

const hasLockedEventParam = computed(() => Boolean(Number(route.query.evento)))

const selectedEvent = computed(() => {
  const fromList = events.value.find((e) => Number(e.eventoId) === Number(selectedId.value))
  if (fromList) return fromList
  if (eventDetail.value) {
    return {
      eventoId: eventDetail.value.id,
      nombre: eventDetail.value.name,
      fechaInicio: eventDetail.value.startDate,
      fechaFin: eventDetail.value.endDate,
      ciudad: eventDetail.value.city,
      nombreLugar: eventDetail.value.venue,
      aforo: eventDetail.value.capacity,
      estado: eventDetail.value.status
    }
  }
  return null
})

const isEventConcluded = computed(() => {
  const ev = selectedEvent.value
  if (!ev) return false
  const st = String(ev.estado || '').toLowerCase()
  if (st.includes('final') || st.includes('cancel')) return true
  const rawEnd = ev.fechaFin || ev.fechaInicio
  if (!rawEnd) return false
  const end = new Date(rawEnd)
  return !Number.isNaN(end.getTime()) && end < new Date()
})

const STATUS_OPTIONS = computed(() => [
  { label: 'Todos los participantes', value: '' },
  { label: 'Ingresaron (Utilizada)', value: 'Utilizada' },
  {
    label: isEventConcluded.value ? 'No asistieron (Sin uso)' : 'Pendientes de ingreso',
    value: 'Valida'
  }
])

const columns = [
  { name: 'codigo', label: 'Código', field: 'codigoCorto', align: 'left' },
  { name: 'nombre', label: 'Participante', field: 'nombre', align: 'left' },
  { name: 'correo', label: 'Correo electrónico', field: 'correo', align: 'left' },
  { name: 'estado', label: 'Asistencia', field: 'estado', align: 'left' },
  { name: 'checkin', label: 'Hora de ingreso', field: 'fechaCheckIn', align: 'left' }
]

const eventOptions = computed(() =>
  events.value.map((e) => ({
    label: `${e.nombre} · ${date(e.fechaInicio)}`,
    value: e.eventoId
  }))
)

// Métricas limpias (sin Anuladas)
const totalIssued = computed(() => Number(summary.value?.entradasVendidas ?? 0))
const totalCheckedIn = computed(() => Number(summary.value?.checkInsRealizados ?? 0))
const totalPendingOrAbsent = computed(() =>
  Math.max(0, Number(summary.value?.validas ?? totalIssued.value - totalCheckedIn.value))
)
const totalCapacity = computed(() =>
  Number(selectedEvent.value?.aforo ?? eventDetail.value?.capacity ?? totalIssued.value)
)

const attendancePercent = computed(() => {
  if (!totalIssued.value) return 0
  return Math.min(100, Math.round((totalCheckedIn.value / totalIssued.value) * 100))
})

const capacityOccupancyPercent = computed(() => {
  if (!totalCapacity.value) return 0
  return Math.min(100, Math.round((totalIssued.value / totalCapacity.value) * 100))
})

// Estilo dinámico para el Donut Chart CSS puro
const donutStyle = computed(() => {
  const pct = attendancePercent.value
  return {
    background: `conic-gradient(#22c55e 0% ${pct}%, rgba(124, 92, 245, 0.22) ${pct}% 100%)`
  }
})

function rowBadgeMeta(estado) {
  const norm = String(estado || '').toLowerCase()
  if (norm === 'utilizada') {
    return { label: 'Ingresó', color: 'positive', icon: 'check_circle' }
  }
  if (norm === 'anulada') {
    return { label: 'Anulada', color: 'negative', icon: 'cancel' }
  }
  return isEventConcluded.value
    ? { label: 'No asistió', color: 'grey-7', icon: 'person_off' }
    : { label: 'Pendiente', color: 'primary', icon: 'schedule' }
}

async function loadEvents() {
  loadingEvents.value = true
  eventsError.value = ''
  try {
    const res = await eventService.getMyEvents()
    events.value = Array.isArray(res) ? res : res?.items || []
    const fromQuery = Number(route.query.evento)
    if (fromQuery) {
      selectedId.value = fromQuery
      if (!events.value.some((e) => Number(e.eventoId) === fromQuery)) {
        eventDetail.value = await eventService.getEventById(fromQuery).catch(() => null)
      }
    } else if (events.value.length === 1) {
      selectedId.value = events.value[0].eventoId
    }
  } catch (e) {
    eventsError.value = e.message
  } finally {
    loadingEvents.value = false
  }
}

async function loadAttendees(page = pagination.value.page, { silent = false } = {}) {
  if (!selectedId.value) return
  if (!silent) loading.value = true
  error.value = ''
  try {
    const res = await eventService.getEventAttendees(selectedId.value, {
      buscar: search.value.trim(),
      estado: status.value,
      pagina: page,
      tamanoPagina: pagination.value.rowsPerPage
    })
    summary.value = res
    rows.value = res?.asistentes || []
    pagination.value = {
      ...pagination.value,
      page: res?.pagina || page,
      rowsNumber: res?.totalResultados || 0
    }
  } catch (e) {
    error.value = e.message
    rows.value = []
    summary.value = null
  } finally {
    loading.value = false
  }
}

function onRequest({ pagination: next }) {
  pagination.value.rowsPerPage = next.rowsPerPage
  loadAttendees(next.page)
}

function exportCsv() {
  if (!rows.value.length) return
  const headers = ['Codigo', 'Participante', 'Correo', 'Estado', 'Hora_Ingreso']
  const csvLines = [
    headers.join(','),
    ...rows.value.map((r) => {
      const code = r.codigoCorto || r.entradaId || ''
      const name = `"${String(r.nombre || '').replace(/"/g, '""')}"`
      const email = `"${String(r.correo || '').replace(/"/g, '""')}"`
      const st = rowBadgeMeta(r.estado).label
      const time = r.checkInRealizado && r.fechaCheckIn ? `"${date(r.fechaCheckIn)}"` : '"Sin ingreso"'
      return [code, name, email, st, time].join(',')
    })
  ]

  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `asistencia_evento_${selectedId.value}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

let searchTimer
let pollTimer

watch(selectedId, (newId) => {
  search.value = ''
  status.value = ''
  summary.value = null
  rows.value = []
  if (newId && Number(route.query.evento) !== Number(newId)) {
    router.replace({ query: { ...route.query, evento: newId } })
  }
  loadAttendees(1)
})

watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => loadAttendees(1), 350)
})

watch(status, () => loadAttendees(1))

onMounted(() => {
  loadEvents()
  pollTimer = setInterval(() => {
    if (selectedId.value && !isEventConcluded.value && !document.hidden) {
      loadAttendees(pagination.value.page, { silent: true })
    }
  }, 15000)
})

onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  clearInterval(pollTimer)
})
</script>

<template>
  <q-page class="container panel-page">
    <!-- Navegación contextual coherente según estado del evento -->
    <div style="margin-bottom: 12px;">
      <router-link
        v-if="selectedId && !isEventConcluded"
        :to="{ path: `/organizador/checkin/${selectedId}`, query: { name: selectedEvent?.nombre } }"
        class="back-link"
      >
        ← Volver a Terminal de Check-in
      </router-link>
      <router-link v-else to="/organizador/mis-eventos" class="back-link">
        ← Volver a Mis eventos
      </router-link>
    </div>

    <!-- Cabecera ejecutiva enfocada en el reporte del evento -->
    <header class="report-header">
      <div>
        <div class="eyebrow">REPORTE DE AFORO Y PARTICIPANTES</div>
        <h1 class="page-heading" style="margin: 4px 0 6px;">
          {{ selectedEvent?.nombre || 'Control de asistencia del evento' }}
        </h1>
        <p v-if="selectedEvent" class="muted" style="margin: 0;">
          <q-icon name="event" size="16px" style="vertical-align: -2px;" />
          {{ date(selectedEvent.fechaInicio) }}<template v-if="selectedEvent.fechaFin"> — {{ date(selectedEvent.fechaFin) }}</template>
          <template v-if="selectedEvent.nombreLugar || selectedEvent.ciudad">
            · <q-icon name="place" size="16px" style="vertical-align: -2px;" />
            {{ [selectedEvent.nombreLugar, selectedEvent.ciudad].filter(Boolean).join(' · ') }}
          </template>
        </p>
        <p v-else class="muted" style="margin: 0;">
          Consulta la nómina de entradas emitidas, registros de ingreso en puerta y tasa de asistencia efectiva.
        </p>
      </div>

      <div v-if="selectedEvent" class="status-chip" :class="isEventConcluded ? 'chip-ended' : 'chip-live'">
        <span class="chip-dot" />
        <span>{{ isEventConcluded ? 'Edición finalizada · Auditoría cerrada' : 'Evento vigente · Monitoreo en vivo' }}</span>
      </div>
    </header>

    <q-banner v-if="eventsError" class="error" role="alert">{{ eventsError }}</q-banner>
    <div v-if="loadingEvents" class="empty"><q-spinner color="primary" size="28px" /> Cargando información del evento…</div>

    <div v-else-if="!events.length && !selectedId && !eventsError" class="empty">
      Aún no tienes eventos organizados. Cuando publiques uno podrás consultar su reporte de asistencia aquí.
    </div>

    <template v-else>
      <!-- Solo muestra selector si se entró a /organizador/asistentes sin ?evento=ID -->
      <div v-if="!hasLockedEventParam && events.length > 1" class="surface" style="margin-bottom: 20px;">
        <q-select
          v-model="selectedId"
          :options="eventOptions"
          emit-value
          map-options
          outlined
          label="Selecciona el evento a auditar"
        />
      </div>

      <div v-if="!selectedId" class="empty">Selecciona un evento para visualizar su reporte de participantes.</div>

      <template v-else>
        <q-banner v-if="error" class="error" role="alert" style="margin-bottom: 16px;">{{ error }}</q-banner>

        <!-- BLOQUE VISUAL: Gráfico Donut + 3 KPIs esenciales -->
        <div v-if="summary" class="analytics-grid">
          <!-- Tarjeta Gráfico Circular de Asistencia -->
          <section class="surface donut-card">
            <div class="donut-ring" :style="donutStyle">
              <div class="donut-hole">
                <strong>{{ attendancePercent }}%</strong>
                <span>Asistencia</span>
              </div>
            </div>

            <div class="donut-legend">
              <h2 class="donut-title">Efectividad de ingreso</h2>
              <p class="muted" style="margin: 2px 0 12px; font-size: 13px;">
                Proporción de entradas validadas en puerta respecto al total emitido.
              </p>

              <div class="legend-item">
                <span class="legend-dot dot-green" />
                <span>Ingresaron</span>
                <strong>{{ totalCheckedIn }}</strong>
              </div>
              <div class="legend-item">
                <span class="legend-dot dot-muted" />
                <span>{{ isEventConcluded ? 'No asistieron' : 'Pendientes' }}</span>
                <strong>{{ totalPendingOrAbsent }}</strong>
              </div>
            </div>
          </section>

          <!-- 3 KPIs esenciales (sin Anuladas) -->
          <div class="kpi-stack">
            <div class="surface kpi-box kpi-box--brand">
              <div class="kpi-top">
                <span class="kpi-label">ENTRADAS EMITIDAS</span>
                <q-icon name="confirmation_number" size="20px" color="primary" />
              </div>
              <div class="kpi-num">
                {{ totalIssued }} <span class="kpi-cap">/ {{ totalCapacity }} aforo</span>
              </div>
              <div class="kpi-bar-row">
                <q-linear-progress
                  :value="capacityOccupancyPercent / 100"
                  rounded
                  size="6px"
                  color="primary"
                  style="flex: 1;"
                />
                <small class="muted">{{ capacityOccupancyPercent }}% vendido</small>
              </div>
            </div>

            <div class="kpi-pair">
              <div class="surface kpi-box">
                <div class="kpi-top">
                  <span class="kpi-label">INGRESARON EN PUERTA</span>
                  <q-icon name="how_to_reg" size="20px" color="positive" />
                </div>
                <div class="kpi-num" style="color: #22c55e;">{{ totalCheckedIn }}</div>
                <small class="muted">Asistencia confirmada</small>
              </div>

              <div class="surface kpi-box">
                <div class="kpi-top">
                  <span class="kpi-label">{{ isEventConcluded ? 'NO ASISTIERON' : 'PENDIENTES' }}</span>
                  <q-icon :name="isEventConcluded ? 'person_off' : 'schedule'" size="20px" color="amber-6" />
                </div>
                <div class="kpi-num">{{ totalPendingOrAbsent }}</div>
                <small class="muted">
                  {{ isEventConcluded ? 'Entradas sin registrar uso' : 'Por validar en acceso' }}
                </small>
              </div>
            </div>
          </div>
        </div>

        <!-- Barra de búsqueda, filtro de estado y exportación CSV -->
        <div class="surface table-toolbar">
          <q-input
            v-model="search"
            outlined
            dense
            clearable
            placeholder="Buscar por nombre, correo o código (TCK-...)..."
            style="min-width: 260px; flex: 1;"
          >
            <template #prepend><q-icon name="search" /></template>
          </q-input>

          <q-select
            v-model="status"
            :options="STATUS_OPTIONS"
            emit-value
            map-options
            outlined
            dense
            label="Filtrar asistencia"
            style="min-width: 210px;"
          />

          <q-btn
            outline
            no-caps
            color="primary"
            icon="download"
            label="Exportar CSV"
            :disable="!rows.length"
            @click="exportCsv"
          />

          <q-btn
            flat
            no-caps
            icon="refresh"
            label="Actualizar"
            :loading="loading"
            @click="loadAttendees()"
          />
        </div>

        <!-- Tabla nominal de participantes -->
        <q-table
          v-model:pagination="pagination"
          flat
          bordered
          row-key="entradaId"
          :rows="rows"
          :columns="columns"
          :loading="loading"
          :rows-per-page-options="[10, 20, 50]"
          rows-per-page-label="Filas por página"
          no-data-label="No se encontraron participantes con los filtros actuales."
          class="participants-table"
          @request="onRequest"
        >
          <template #body-cell-codigo="props">
            <q-td :props="props">
              <code class="ticket-pill">{{ props.row.codigoCorto || props.row.entradaId?.slice(0, 8) }}</code>
            </q-td>
          </template>

          <template #body-cell-nombre="props">
            <q-td :props="props">
              <strong>{{ props.row.nombre || 'Asistente registrado' }}</strong>
            </q-td>
          </template>

          <template #body-cell-estado="props">
            <q-td :props="props">
              <q-badge
                :color="rowBadgeMeta(props.row.estado).color"
                rounded
                style="padding: 4px 10px; font-weight: 700;"
              >
                <q-icon
                  :name="rowBadgeMeta(props.row.estado).icon"
                  size="13px"
                  style="margin-right: 4px;"
                />
                {{ rowBadgeMeta(props.row.estado).label }}
              </q-badge>
            </q-td>
          </template>

          <template #body-cell-checkin="props">
            <q-td :props="props">
              <span v-if="props.row.checkInRealizado" style="font-weight: 600;">
                {{ date(props.row.fechaCheckIn) }}
              </span>
              <span v-else class="muted">
                {{ isEventConcluded ? 'Sin registro' : 'Aún no ingresa' }}
              </span>
            </q-td>
          </template>
        </q-table>
      </template>
    </template>
  </q-page>
</template>

<style scoped>
.report-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 22px;
}

.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  border: 1px solid var(--border-color);
  background: var(--bg-secondary);
}

.chip-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.chip-live {
  color: #22c55e;
  border-color: rgba(34, 197, 94, 0.38);
  background: rgba(34, 197, 94, 0.1);
}

.chip-ended {
  color: var(--text-secondary);
}

/* Grid analítico superior */
.analytics-grid {
  display: grid;
  grid-template-columns: minmax(300px, 1.05fr) minmax(300px, 1.25fr);
  gap: 18px;
  margin-bottom: 20px;
}

@media (max-width: 820px) {
  .analytics-grid {
    grid-template-columns: 1fr;
  }
}

.donut-card {
  padding: 22px 24px;
  border-radius: 20px;
  display: flex;
  align-items: center;
  gap: 22px;
  flex-wrap: wrap;
}

.donut-ring {
  width: 124px;
  height: 124px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  transition: background 0.3s ease;
}

.donut-hole {
  width: 86px;
  height: 86px;
  border-radius: 50%;
  background: var(--bg-secondary);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.1;
}

.donut-hole strong {
  font-size: 22px;
  font-weight: 900;
  color: var(--text-primary);
}

.donut-hole span {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-secondary);
  margin-top: 2px;
}

.donut-legend {
  flex: 1;
  min-width: 170px;
}

.donut-title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  color: var(--text-primary);
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  color: var(--text-secondary);
  margin-top: 6px;
}

.legend-item strong {
  margin-left: auto;
  color: var(--text-primary);
  font-size: 14px;
}

.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.dot-green {
  background: #22c55e;
}

.dot-muted {
  background: rgba(124, 92, 245, 0.45);
}

/* KPIs derechos */
.kpi-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.kpi-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

@media (max-width: 520px) {
  .kpi-pair {
    grid-template-columns: 1fr;
  }
}

.kpi-box {
  padding: 16px 20px;
  border-radius: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.kpi-box--brand {
  border-color: rgba(124, 92, 245, 0.5);
  background: linear-gradient(145deg, rgba(124, 92, 245, 0.12), var(--bg-secondary));
}

.kpi-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.kpi-label {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: var(--text-secondary);
}

.kpi-num {
  font-size: 26px;
  font-weight: 900;
  line-height: 1.15;
  color: var(--text-primary);
}

.kpi-cap {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-secondary);
}

.kpi-bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}

/* Toolbar y tabla */
.table-toolbar {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  align-items: center;
  padding: 14px 16px;
  border-radius: 16px;
  margin-bottom: 16px;
}

.participants-table {
  border-radius: 16px;
  overflow: hidden;
  background: var(--bg-secondary);
}

.ticket-pill {
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  padding: 3px 9px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 700;
}
</style>