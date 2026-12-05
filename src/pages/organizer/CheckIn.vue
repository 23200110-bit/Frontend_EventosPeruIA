<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Html5Qrcode } from 'html5-qrcode'
import { eventService } from '@/services/eventService'
import { ticketService } from '@/services/ticketService'
import { session } from '@/stores/authStore'
import { date } from '@/utils/formatters'

const route = useRoute()
const eventId = Number(route.params.eventoId)
const STORAGE_KEY = `eventosperu_checkin_logs_${eventId}`

const event = ref(null)
const loadingEvent = ref(true)
const isAuthorizedOrganizer = ref(false)
const accessError = ref('')

const checkedInCount = ref(0)
const recentLogs = ref([])
const logFilter = ref('all') // 'all' | 'ok' | 'err'

// Detecta si el evento ya finalizó o fue cancelado
const isEventConcluded = computed(() => {
  if (!event.value) return false
  const st = (event.value.status || '').toLowerCase()
  if (st.includes('final') || st.includes('cancel')) return true
  const rawEnd = event.value.endDate || event.value.startDate
  if (!rawEnd) return false
  const endDate = new Date(rawEnd)
  return !Number.isNaN(endDate.getTime()) && endDate < new Date()
})

// Apertura de puertas: 2 horas antes del inicio del evento
const doorOpenDate = computed(() => {
  if (!event.value?.startDate) return null
  const startMs = new Date(event.value.startDate).getTime()
  if (Number.isNaN(startMs)) return null
  return new Date(startMs - 2 * 60 * 60 * 1000)
})

const isDoorNotOpenYet = computed(() => {
  if (isEventConcluded.value || !doorOpenDate.value) return false
  return Date.now() < doorOpenDate.value.getTime()
})

const soldTicketsCount = computed(() => {
  if (!event.value) return 0
  return Math.max(0, Number(event.value.capacity ?? 0) - Number(event.value.availableSpots ?? 0))
})

const pendingTicketsCount = computed(() =>
  Math.max(0, soldTicketsCount.value - checkedInCount.value)
)

const attendanceRate = computed(() => {
  if (!soldTicketsCount.value) return 0
  return Math.min(100, Math.round((checkedInCount.value / soldTicketsCount.value) * 100))
})

// Estado exclusivo para el recuadro dentro de "2. Ingreso Manual (Contingencia)"
const manualCode = ref('')
const manualLastScan = ref(null)

// Historial filtrado
const filteredLogs = computed(() => {
  if (logFilter.value === 'ok') return recentLogs.value.filter((l) => l.ok)
  if (logFilter.value === 'err') return recentLogs.value.filter((l) => !l.ok)
  return recentLogs.value
})

const approvedLogsCount = computed(() => recentLogs.value.filter((l) => l.ok).length)
const rejectedLogsCount = computed(() => recentLogs.value.filter((l) => !l.ok).length)

// Estados de feedback visual tipo terminal de puerta
const busy = ref(false)
const feedbackState = ref('idle') // 'idle' | 'scanning' | 'approved' | 'rejected'
const feedbackData = reactive({
  title: '',
  message: '',
  holder: '',
  code: '',
  method: 'QR',
  time: null
})
let feedbackTimer = null

// Control de cámara QR real (html5-qrcode)
const cameraActive = ref(false)
const cameraError = ref('')
let html5QrCode = null
let lastScannedCode = ''
let lastScannedAt = 0

function readStoredLogs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function persistLogs(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 120)))
  } catch {
    // Ignorar si almacenamiento está lleno
  }
}

function playScannerTone(type) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)

    if (type === 'approved') {
      osc.type = 'sine'
      osc.frequency.setValueAtTime(880, ctx.currentTime)
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.09)
      gain.gain.setValueAtTime(0.12, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25)
      osc.start()
      osc.stop(ctx.currentTime + 0.25)
    } else {
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(220, ctx.currentTime)
      osc.frequency.setValueAtTime(165, ctx.currentTime + 0.14)
      gain.gain.setValueAtTime(0.12, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32)
      osc.start()
      osc.stop(ctx.currentTime + 0.32)
    }
  } catch {
    // Ignorar si el navegador bloquea audio sin interacción previa
  }
}

function showFeedback(state, payload, autoHideMs = 2600) {
  clearTimeout(feedbackTimer)
  feedbackState.value = state
  Object.assign(feedbackData, {
    title: payload.title || '',
    message: payload.message || '',
    holder: payload.holder || '',
    code: payload.code || '',
    method: payload.method || 'QR',
    time: payload.time || new Date().toISOString()
  })

  if (state === 'approved' || state === 'rejected') {
    playScannerTone(state)
  }

  if (autoHideMs > 0) {
    feedbackTimer = setTimeout(() => {
      feedbackState.value = 'idle'
    }, autoHideMs)
  }
}

function dismissFeedback() {
  clearTimeout(feedbackTimer)
  feedbackState.value = 'idle'
}

// Carga y sincroniza los check-ins ya hechos en el servidor + los guardados en navegador
async function syncPersistedHistory() {
  const localLogs = readStoredLogs()
  try {
    const res = await eventService.getEventAttendees(eventId, {
      estado: 'Utilizada',
      pagina: 1,
      tamanoPagina: 100
    })

    const usedItems = Array.isArray(res)
      ? res
      : res?.items || res?.asistentes || res?.data || []

    const serverUsedCount =
      res?.checkInsRealizados ?? res?.utilizadas ?? res?.Utilizadas ?? usedItems.length

    if (typeof serverUsedCount === 'number' && serverUsedCount >= 0) {
      checkedInCount.value = serverUsedCount
    }

    const serverLogs = usedItems.map((item) => {
      const uuid = item.entradaId || item.ticketId || ''
      const short = item.codigoCorto || uuid
      return {
        ok: true,
        code: uuid || short,
        shortCode: short,
        holder:
          item.nombreTitular ||
          item.titular ||
          item.asistente ||
          item.nombreCompleto ||
          'Asistente verificado',
        method: item.metodoIngreso || 'Check-in',
        time: item.fechaUso || item.fechaCheckIn || item.fechaCompra || new Date().toISOString()
      }
    })

    // Fusiona registros del servidor con los locales evitando duplicar aprobados
    const knownApprovedKeys = new Set(
      serverLogs.flatMap((s) => [s.code, s.shortCode].filter(Boolean).map((k) => k.toLowerCase()))
    )

    const merged = [
      ...serverLogs,
      ...localLogs.filter((l) => {
        if (!l.ok) return true
        const key1 = String(l.code || '').toLowerCase()
        const key2 = String(l.shortCode || '').toLowerCase()
        return !knownApprovedKeys.has(key1) && !knownApprovedKeys.has(key2)
      })
    ].sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0))

    recentLogs.value = merged
    persistLogs(merged)
  } catch {
    recentLogs.value = localLogs
  }
}

async function loadEventInfo() {
  loadingEvent.value = true
  accessError.value = ''
  try {
    const [detail, myEventsRes] = await Promise.all([
      eventService.getEventById(eventId),
      session.user ? eventService.getMyEvents().catch(() => []) : Promise.resolve([])
    ])
    event.value = detail

    const mineList = Array.isArray(myEventsRes) ? myEventsRes : myEventsRes?.items || []
    const ownsByList = mineList.some(
      (e) => Number(e.eventoId ?? e.eventId ?? e.id) === Number(eventId)
    )

    const myName = String(
      session.user?.nombreCompleto ??
        session.user?.fullName ??
        session.user?.name ??
        `${session.user?.firstName || ''} ${session.user?.lastName || ''}`
    )
      .trim()
      .toLowerCase()
    const myId = Number(session.user?.userId || session.user?.id || 0)
    const orgId = Number(detail?.organizerId ?? detail?.organizadorId ?? 0)

    isAuthorizedOrganizer.value = Boolean(
      ownsByList ||
        (myId > 0 && orgId === myId) ||
        (myName && (detail?.organizer || '').trim().toLowerCase() === myName)
    )

    if (!isAuthorizedOrganizer.value) {
      accessError.value =
        'Acceso denegado: solo el organizador que administra este evento puede realizar el Check-in.'
    } else {
      await syncPersistedHistory()
    }
  } catch (e) {
    accessError.value = e.message
  } finally {
    loadingEvent.value = false
  }
}

async function startCamera() {
  if (isEventConcluded.value || isDoorNotOpenYet.value) return
  cameraError.value = ''
  try {
    html5QrCode = new Html5Qrcode('qr-reader-box')
    cameraActive.value = true
    await html5QrCode.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 240, height: 240 } },
      async (decodedText) => {
        const cleanCode = decodedText.trim()
        const now = Date.now()
        if (busy.value) return
        if (cleanCode === lastScannedCode && now - lastScannedAt < 3000) return

        lastScannedCode = cleanCode
        lastScannedAt = now

        await processValidation(cleanCode, 'QR')
      },
      () => {}
    )
  } catch {
    cameraActive.value = false
    cameraError.value =
      'No se pudo acceder a la cámara (verifica permisos del navegador o usa el ingreso manual).'
  }
}

async function stopCamera() {
  if (html5QrCode && cameraActive.value) {
    try {
      await html5QrCode.stop()
      html5QrCode.clear()
    } catch {
      // Ignorar al desmontar
    }
  }
  cameraActive.value = false
}

async function processValidation(rawCode, method) {
  if (isEventConcluded.value || isDoorNotOpenYet.value) return
  const code = (rawCode || '').trim()
  if (!code) {
    showFeedback(
      'rejected',
      {
        title: 'Código vacío',
        message: 'Ingresa un código corto (TCK-...) o UUID antes de validar.',
        method
      },
      2400
    )
    return
  }

  busy.value = true
  showFeedback(
    'scanning',
    {
      title: 'Validando entrada...',
      message: 'Verificando autenticidad y estado en puerta',
      code,
      method
    },
    0
  )

  try {
    const validatorId = Number(
      session.user?.userId ||
        session.user?.id ||
        event.value?.organizerId ||
        event.value?.organizadorId ||
        1
    )

    const payload = {
      eventoId: eventId,
      codigoTicket: code,
      metodoIngreso: method,
      validadoPorId: validatorId,
      dispositivo: method === 'QR' ? 'Escáner Cámara Web' : 'Terminal Manual'
    }

    const res = await ticketService.validateQr(payload)
    checkedInCount.value += 1

    const shortCode = res.codigoCorto || code
    const displayHistoryCode = res.entradaId || code
    const holderName = res.titular || 'Asistente verificado'
    const validatedAt = res.fechaUso || res.fechaValidacion || new Date().toISOString()

    showFeedback('approved', {
      title: '¡ACCESO APROBADO!',
      message: res.message || 'Entrada validada correctamente.',
      holder: holderName,
      code: shortCode,
      method,
      time: validatedAt
    })

    const newEntry = {
      ok: true,
      code: displayHistoryCode,
      shortCode,
      holder: holderName,
      method,
      time: validatedAt
    }

    recentLogs.value.unshift(newEntry)
    persistLogs(recentLogs.value)

    // El recuadro de "Ingreso Manual" SOLO se actualiza si se usó el ingreso manual
    if (method === 'Manual') {
      manualLastScan.value = {
        ok: true,
        code: shortCode,
        holder: holderName
      }
      manualCode.value = ''
    }
  } catch (e) {
    let reason = e.message || 'Entrada inválida o ya utilizada.'

    if (e.status === 401) {
      reason = 'Sesión expirada. Por favor, inicia sesión nuevamente.'
    } else if (e.status === 403) {
      reason = 'No tienes permiso para validar entradas en este evento.'
    }

    showFeedback(
      'rejected',
      {
        title: 'ACCESO RECHAZADO',
        message: reason,
        code,
        method,
        time: new Date().toISOString()
      },
      3000
    )

    // Si en el historial ya hubo una entrada aprobada con ese código/UUID, rescatamos su código corto para el manual
    const knownMatch = recentLogs.value.find(
      (l) =>
        String(l.code || '').toLowerCase() === code.toLowerCase() ||
        String(l.shortCode || '').toLowerCase() === code.toLowerCase()
    )
    const shortDisplay = knownMatch?.shortCode || code

    const rejectedEntry = {
      ok: false,
      code,
      shortCode: shortDisplay,
      reason,
      method,
      time: new Date().toISOString()
    }

    recentLogs.value.unshift(rejectedEntry)
    persistLogs(recentLogs.value)

    // SOLO actualiza el recuadro de "Ingreso Manual" si el intento vino del formulario Manual
    if (method === 'Manual') {
      manualLastScan.value = {
        ok: false,
        code: shortDisplay,
        reason
      }
    }
  } finally {
    busy.value = false
  }
}

onMounted(loadEventInfo)
onBeforeUnmount(() => {
  clearTimeout(feedbackTimer)
  stopCamera()
})
</script>

<template>
  <q-page class="container checkin-page">
    <!-- Cabecera superior -->
    <div class="checkin-topbar">
      <div>
        <router-link
          :to="{ path: '/organizador/asistentes', query: { evento: eventId } }"
          class="back-link"
        >
          ← Volver a gestión de asistentes
        </router-link>

        <div class="eyebrow" style="margin-top: 8px;">
          {{
            isEventConcluded
              ? 'RESUMEN DE ASISTENCIA · EVENTO CONCLUIDO'
              : 'CONTROL DE ACCESO EN PUERTA · HU-12'
          }}
        </div>
        <h1 class="page-heading" style="margin-bottom: 6px;">
          {{ isEventConcluded ? 'Resumen de Check-in' : 'Terminal de Check-in' }}:
          {{ event?.name || route.query.name || 'Cargando evento...' }}
        </h1>
        <p v-if="event" class="muted" style="margin: 0;">
          <q-icon name="event" size="16px" style="vertical-align: -2px;" />
          {{ date(event.startDate) }}<template v-if="event.endDate"> — {{ date(event.endDate) }}</template>
          <template v-if="event.venue || event.city">
            · <q-icon name="place" size="16px" style="vertical-align: -2px;" />
            {{ [event.venue, event.city].filter(Boolean).join(' · ') }}
          </template>
        </p>
      </div>

      <div v-if="event && isAuthorizedOrganizer" class="door-status-pill" :class="{
        'door-status--open': !isEventConcluded && !isDoorNotOpenYet,
        'door-status--wait': isDoorNotOpenYet,
        'door-status--closed': isEventConcluded
      }">
        <span class="door-status-dot" />
        <span>
          {{
            isEventConcluded
              ? 'Puerta cerrada · Evento finalizado'
              : isDoorNotOpenYet
                ? 'Apertura 2 h antes del evento'
                : 'Puerta activa · Escaneo habilitado'
          }}
        </span>
      </div>
    </div>

    <q-banner v-if="accessError" class="error" role="alert" style="margin-bottom: 20px;">
      {{ accessError }}
    </q-banner>

    <div v-if="loadingEvent" class="empty">
      <q-spinner color="primary" size="28px" /> Verificando permisos y cargando historial de puerta…
    </div>

    <template v-else-if="isAuthorizedOrganizer">
      <!-- 4 KPIs de Control en Puerta -->
      <div class="kpi-grid">
        <div class="surface kpi-card kpi-card--brand">
          <div class="kpi-card__head">
            <span class="kpi-card__label">INGRESADOS EN PUERTA</span>
            <q-icon name="how_to_reg" size="20px" class="kpi-icon-brand" />
          </div>
          <div class="kpi-card__value">{{ checkedInCount }}</div>
          <small class="muted">Asistentes validados</small>
        </div>

        <div class="surface kpi-card">
          <div class="kpi-card__head">
            <span class="kpi-card__label">PENDIENTES DE INGRESO</span>
            <q-icon name="schedule" size="20px" color="amber-6" />
          </div>
          <div class="kpi-card__value">{{ pendingTicketsCount }}</div>
          <small class="muted">Entradas aún sin escanear</small>
        </div>

        <div class="surface kpi-card">
          <div class="kpi-card__head">
            <span class="kpi-card__label">ENTRADAS VENDIDAS</span>
            <q-icon name="confirmation_number" size="20px" color="light-blue-5" />
          </div>
          <div class="kpi-card__value">
            {{ soldTicketsCount }} <span class="kpi-card__sub">/ {{ event?.capacity ?? 0 }}</span>
          </div>
          <small class="muted">Aforo total del recinto</small>
        </div>

        <div class="surface kpi-card">
          <div class="kpi-card__head">
            <span class="kpi-card__label">OCUPACIÓN EN SALA</span>
            <q-icon name="insights" size="20px" color="positive" />
          </div>
          <div class="kpi-card__value" style="color: #22c55e;">{{ attendanceRate }}%</div>
          <q-linear-progress
            :value="attendanceRate / 100"
            rounded
            size="6px"
            color="positive"
            style="margin-top: 6px;"
          />
        </div>
      </div>

      <!-- MODO 1: RESUMEN CUANDO EL EVENTO YA CONCLUYÓ -->
      <section
        v-if="isEventConcluded"
        class="surface concluded-panel"
      >
        <div class="concluded-panel__body">
          <div class="concluded-icon-wrap">
            <q-icon name="event_available" size="34px" color="primary" />
          </div>
          <div>
            <h2 style="margin: 0; font-size: 1.3rem; font-weight: 800;">Control de puerta cerrado</h2>
            <p class="muted" style="margin: 4px 0 0;">
              Este evento concluyó el <strong>{{ date(event?.endDate || event?.startDate) }}</strong>.
              El escáner QR y el ingreso manual están deshabilitados, pero puedes consultar el historial completo de ingresos realizados.
            </p>
          </div>
        </div>

        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <q-btn
            unelevated
            no-caps
            color="primary"
            icon="people"
            label="Ver listado completo de asistentes"
            :to="{ path: '/organizador/asistentes', query: { evento: eventId } }"
          />
          <q-btn
            outline
            no-caps
            color="primary"
            icon="arrow_back"
            label="Volver a Mis eventos"
            to="/organizador/mis-eventos"
          />
        </div>
      </section>

      <!-- MODO 2: PUERTAS AÚN CERRADAS (Faltan más de 2 horas para el inicio) -->
      <section
        v-else-if="isDoorNotOpenYet"
        class="surface concluded-panel"
      >
        <div class="concluded-panel__body">
          <div class="concluded-icon-wrap" style="background: rgba(245, 158, 11, 0.14);">
            <q-icon name="lock_clock" size="34px" color="amber-6" />
          </div>
          <div>
            <h2 style="margin: 0; font-size: 1.3rem; font-weight: 800;">Puertas aún cerradas</h2>
            <p class="muted" style="margin: 4px 0 0;">
              El control de acceso QR se habilitará automáticamente <strong>2 horas antes</strong> del inicio del evento
              (a partir del <strong>{{ date(doorOpenDate) }}</strong>), en sincronía con la activación de entradas de los asistentes.
            </p>
          </div>
        </div>

        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <q-btn
            unelevated
            no-caps
            color="primary"
            icon="people"
            label="Ver asistentes registrados"
            :to="{ path: '/organizador/asistentes', query: { evento: eventId } }"
          />
          <q-btn
            outline
            no-caps
            color="primary"
            icon="arrow_back"
            label="Volver a Mis eventos"
            to="/organizador/mis-eventos"
          />
        </div>
      </section>

      <!-- MODO 3: TERMINAL ACTIVA (2 columnas equilibradas y completas) -->
      <div v-else class="terminal-grid">
        <!-- Panel Izquierdo: Escáner de Cámara QR Real -->
        <section class="surface terminal-card">
          <div class="terminal-card__header">
            <div class="step-badge">1</div>
            <div>
              <h2 class="terminal-card__title">Escaneo con Cámara QR</h2>
              <p class="muted" style="margin: 2px 0 0; font-size: 13px;">
                Lectura óptica instantánea desde dispositivo móvil o webcam.
              </p>
            </div>
          </div>

          <div class="scanner-stage">
            <div
              class="scanner-frame"
              :class="{
                'frame-scanning': feedbackState === 'scanning',
                'frame-approved': feedbackState === 'approved',
                'frame-rejected': feedbackState === 'rejected',
                'frame-idle': !cameraActive
              }"
            >
              <div id="qr-reader-box" class="qr-reader-target" />
              <div v-if="!cameraActive" class="scanner-placeholder">
                <div class="scanner-placeholder__icon">
                  <q-icon name="qr_code_scanner" size="42px" color="primary" />
                </div>
                <strong>Cámara en espera</strong>
                <span>Presiona «Activar cámara QR» para comenzar a escanear entradas en puerta.</span>
              </div>
            </div>
          </div>

          <q-banner v-if="cameraError" class="error" style="margin-top: 12px;">
            {{ cameraError }}
          </q-banner>

          <div class="terminal-card__actions">
            <q-btn
              v-if="!cameraActive"
              unelevated
              rounded
              no-caps
              color="primary"
              icon="photo_camera"
              label="Activar cámara QR"
              class="full-width"
              style="min-height: 44px; font-weight: 700;"
              @click="startCamera"
            />
            <q-btn
              v-else
              outline
              rounded
              no-caps
              color="negative"
              icon="videocam_off"
              label="Detener cámara"
              class="full-width"
              style="min-height: 44px; font-weight: 700;"
              @click="stopCamera"
            />
          </div>
        </section>

        <!-- Panel Derecho: Ingreso Manual + Protocolo rápido -->
        <div class="terminal-right-col">
          <section class="surface terminal-card">
            <div class="terminal-card__header">
              <div class="step-badge">2</div>
              <div>
                <h2 class="terminal-card__title">Ingreso Manual (Contingencia)</h2>
                <p class="muted" style="margin: 2px 0 0; font-size: 13px;">
                  Para pantallas con brillo bajo o lectores sin cámara disponible.
                </p>
              </div>
            </div>

            <q-form @submit.prevent="processValidation(manualCode, 'Manual')" class="form-stack">
              <q-input
                outlined
                v-model="manualCode"
                label="Código corto (TCK-...) o UUID de entrada"
                placeholder="Ej. TCK-8D23B83518"
                clearable
              >
                <template #prepend>
                  <q-icon name="confirmation_number" color="primary" />
                </template>
              </q-input>

              <q-btn
                type="submit"
                unelevated
                rounded
                no-caps
                color="primary"
                icon="verified"
                label="Validar ingreso manual"
                :loading="busy"
                :disable="!manualCode.trim()"
                style="min-height: 44px; font-weight: 700;"
              />
            </q-form>

            <!-- SOLO se imprime aquí si se usó el formulario de Ingreso Manual -->
            <div
              v-if="manualLastScan"
              class="manual-scan-pill"
              :class="manualLastScan.ok ? 'pill-ok' : 'pill-err'"
            >
              <div style="display: flex; align-items: center; gap: 8px;">
                <q-icon :name="manualLastScan.ok ? 'check_circle' : 'cancel'" size="20px" />
                <strong>
                  {{ manualLastScan.ok ? 'Aprobado (Manual):' : 'Rechazado (Manual):' }}
                  {{ manualLastScan.code }}
                </strong>
              </div>
              <span>{{ manualLastScan.ok ? manualLastScan.holder : manualLastScan.reason }}</span>
            </div>
          </section>

          <!-- Tarjeta de protocolo de seguridad en puerta para llenar equilibrio visual -->
          <section class="surface protocol-card">
            <div class="protocol-card__title">
              <q-icon name="shield" size="18px" color="primary" />
              <span>Validaciones activas en puerta</span>
            </div>
            <ul class="protocol-list">
              <li>
                <q-icon name="check_circle" size="16px" color="positive" />
                <span>Verificación criptográfica y pertenencia al evento</span>
              </li>
              <li>
                <q-icon name="check_circle" size="16px" color="positive" />
                <span>Bloqueo inmediato de capturas duplicadas o entradas ya usadas</span>
              </li>
              <li>
                <q-icon name="check_circle" size="16px" color="positive" />
                <span>Registro persistente de asistencia sincronizado con el servidor</span>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <!-- HISTORIAL PERSISTENTE DE CHECK-IN DEL EVENTO -->
      <section class="surface history-section">
        <div class="history-header">
          <div>
            <div class="eyebrow">BITÁCORA DE ACCESO</div>
            <h2 class="terminal-card__title" style="margin: 2px 0 0;">
              Historial de Check-in del evento ({{ recentLogs.length }})
            </h2>
          </div>

          <div class="history-filters">
            <button
              type="button"
              class="filter-chip"
              :class="{ 'is-active': logFilter === 'all' }"
              @click="logFilter = 'all'"
            >
              Todas ({{ recentLogs.length }})
            </button>
            <button
              type="button"
              class="filter-chip"
              :class="{ 'is-active': logFilter === 'ok' }"
              @click="logFilter = 'ok'"
            >
              Aprobadas ({{ approvedLogsCount }})
            </button>
            <button
              type="button"
              class="filter-chip"
              :class="{ 'is-active': logFilter === 'err' }"
              @click="logFilter = 'err'"
            >
              Rechazadas ({{ rejectedLogsCount }})
            </button>
          </div>
        </div>

        <div v-if="!filteredLogs.length" class="history-empty">
          <q-icon name="history" size="28px" color="grey-6" />
          <p style="margin: 6px 0 0;">
            Aún no hay lecturas registradas en esta vista. Cada entrada validada o rechazada quedará guardada aquí automáticamente.
          </p>
        </div>

        <div v-else class="history-list">
          <article
            v-for="(log, idx) in filteredLogs"
            :key="`${log.code}-${log.time}-${idx}`"
            class="history-row"
            :class="log.ok ? 'history-row--ok' : 'history-row--err'"
          >
            <div class="history-row__left">
              <div class="history-badge" :class="log.ok ? 'badge-ok' : 'badge-err'">
                <q-icon :name="log.ok ? 'check_circle' : 'cancel'" size="16px" />
                <span>{{ log.ok ? 'Aceptado' : 'Rechazado' }}</span>
              </div>

              <div class="history-row__info">
                <div class="history-code">
                  <code>{{ log.code }}</code>
                  <span v-if="log.shortCode && log.shortCode !== log.code" class="short-tag">
                    {{ log.shortCode }}
                  </span>
                </div>
                <p class="history-detail">
                  {{ log.ok ? log.holder : log.reason }}
                  <span class="method-pill">{{ log.method }}</span>
                </p>
              </div>
            </div>

            <small class="muted history-time">{{ date(log.time) }}</small>
          </article>
        </div>
      </section>
    </template>

    <!-- OVERLAY DE REACCIÓN EN PANTALLA -->
    <transition name="pop-fade">
      <div
        v-if="feedbackState !== 'idle'"
        class="gate-overlay"
        :class="`gate-${feedbackState}`"
        @click="dismissFeedback"
      >
        <div class="gate-card" @click.stop>
          <template v-if="feedbackState === 'scanning'">
            <q-spinner-dots color="grey-8" size="52px" />
            <h2 class="gate-title">{{ feedbackData.title }}</h2>
            <p class="gate-sub">{{ feedbackData.message }}</p>
            <div class="gate-code">{{ feedbackData.code }}</div>
          </template>

          <template v-else-if="feedbackState === 'approved'">
            <div class="gate-icon-circle approved-circle">
              <q-icon name="check" size="48px" color="white" />
            </div>
            <h2 class="gate-title text-positive">{{ feedbackData.title }}</h2>
            <p class="gate-holder">{{ feedbackData.holder }}</p>
            <div class="gate-code">{{ feedbackData.code }} · {{ feedbackData.method }}</div>
            <p class="gate-sub">{{ date(feedbackData.time) }}</p>
          </template>

          <template v-else-if="feedbackState === 'rejected'">
            <div class="gate-icon-circle rejected-circle">
              <q-icon name="close" size="48px" color="white" />
            </div>
            <h2 class="gate-title text-negative">{{ feedbackData.title }}</h2>
            <p class="gate-reason">{{ feedbackData.message }}</p>
            <div v-if="feedbackData.code" class="gate-code">{{ feedbackData.code }}</div>
          </template>

          <q-btn
            v-if="feedbackState !== 'scanning'"
            flat
            no-caps
            size="sm"
            color="grey-7"
            label="Continuar escaneando"
            style="margin-top: 12px;"
            @click="dismissFeedback"
          />
        </div>
      </div>
    </transition>
  </q-page>
</template>

<style scoped>
.checkin-page {
  padding-bottom: 40px;
}

.checkin-topbar {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 22px;
}

.door-status-pill {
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

.door-status-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: currentColor;
}

.door-status--open {
  color: #22c55e;
  border-color: rgba(34, 197, 94, 0.4);
  background: rgba(34, 197, 94, 0.1);
}

.door-status--wait {
  color: #f59e0b;
  border-color: rgba(245, 158, 11, 0.4);
  background: rgba(245, 158, 11, 0.1);
}

.door-status--closed {
  color: var(--text-secondary);
}

/* KPIs */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 16px;
  margin-bottom: 22px;
}

.kpi-card {
  padding: 18px 20px;
  border-radius: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.kpi-card--brand {
  border-color: rgba(124, 92, 245, 0.55);
  background: linear-gradient(145deg, rgba(124, 92, 245, 0.14), var(--bg-secondary));
}

.kpi-icon-brand {
  color: var(--brand);
}

.kpi-card__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.kpi-card__label {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: var(--text-secondary);
}

.kpi-card__value {
  font-size: 28px;
  font-weight: 900;
  line-height: 1.15;
  color: var(--text-primary);
}

.kpi-card__sub {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-secondary);
}

/* Paneles principales */
.concluded-panel {
  padding: 28px;
  border-radius: 20px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.concluded-panel__body {
  display: flex;
  align-items: center;
  gap: 16px;
}

.concluded-icon-wrap {
  width: 60px;
  height: 60px;
  border-radius: 16px;
  background: rgba(124, 92, 245, 0.14);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.terminal-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(330px, 1fr));
  gap: 20px;
  align-items: stretch;
}

.terminal-right-col {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.terminal-card {
  padding: 24px;
  border-radius: 20px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 16px;
}

.terminal-card__header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.step-badge {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--brand);
  color: #ffffff;
  font-weight: 800;
  font-size: 14px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.terminal-card__title {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  color: var(--text-primary);
}

.scanner-stage {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
}

.scanner-frame {
  position: relative;
  width: 100%;
  min-height: 250px;
  border-radius: 16px;
  overflow: hidden;
  border: 2px solid var(--border-color);
  background: var(--bg-primary);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.scanner-frame.frame-idle {
  border-style: dashed;
}

.qr-reader-target {
  width: 100%;
}

.scanner-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
  gap: 8px;
  color: var(--text-secondary);
}

.scanner-placeholder strong {
  color: var(--text-primary);
  font-size: 15px;
}

.scanner-placeholder span {
  font-size: 13px;
  max-width: 280px;
}

.scanner-placeholder__icon {
  width: 68px;
  height: 68px;
  border-radius: 20px;
  background: rgba(124, 92, 245, 0.14);
  display: grid;
  place-items: center;
  margin-bottom: 4px;
}

.frame-scanning {
  border-color: #64748b;
  box-shadow: 0 0 0 4px rgba(100, 116, 139, 0.25);
}

.frame-approved {
  border-color: #16a34a;
  box-shadow: 0 0 0 6px rgba(22, 163, 74, 0.28);
}

.frame-rejected {
  border-color: #dc2626;
  box-shadow: 0 0 0 6px rgba(220, 38, 38, 0.28);
}

/* Píldora exclusiva de Ingreso Manual */
.manual-scan-pill {
  padding: 12px 14px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.pill-ok {
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.38);
}

.pill-err {
  background: rgba(239, 68, 68, 0.14);
  color: #f87171;
  border: 1px solid rgba(239, 68, 68, 0.38);
}

/* Protocolo de seguridad */
.protocol-card {
  padding: 20px 24px;
  border-radius: 20px;
  flex: 1;
}

.protocol-card__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 800;
  font-size: 14px;
  color: var(--text-primary);
  margin-bottom: 12px;
}

.protocol-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 13px;
  color: var(--text-secondary);
}

.protocol-list li {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Historial persistente */
.history-section {
  margin-top: 22px;
  padding: 24px;
  border-radius: 20px;
}

.history-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 16px;
}

.history-filters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.filter-chip {
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-primary);
  color: var(--text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.filter-chip:hover {
  border-color: var(--brand);
  color: var(--text-primary);
}

.filter-chip.is-active {
  background: var(--brand);
  border-color: var(--brand);
  color: #ffffff;
}

.history-empty {
  text-align: center;
  padding: 28px 16px;
  color: var(--text-secondary);
  font-size: 13.5px;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.history-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-radius: 14px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
}

.history-row--ok {
  border-left: 4px solid #22c55e;
}

.history-row--err {
  border-left: 4px solid #ef4444;
}

.history-row__left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.history-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}

.badge-ok {
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
}

.badge-err {
  background: rgba(239, 68, 68, 0.14);
  color: #f87171;
}

.history-code {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
}

.short-tag {
  background: rgba(124, 92, 245, 0.16);
  color: var(--brand);
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
}

.history-detail {
  margin: 3px 0 0;
  font-size: 13px;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.method-pill {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 6px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
}

.history-time {
  white-space: nowrap;
  font-size: 12px;
}

/* Overlay de reacción */
.gate-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  backdrop-filter: blur(4px);
  transition: background-color 0.2s ease;
}

.gate-scanning {
  background: rgba(15, 23, 42, 0.45);
}

.gate-approved {
  background: rgba(20, 83, 45, 0.72);
}

.gate-rejected {
  background: rgba(127, 29, 29, 0.75);
}

.gate-card {
  background: #ffffff;
  border-radius: 22px;
  padding: 32px 28px;
  width: 100%;
  max-width: 400px;
  text-align: center;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.28);
}

.gate-approved .gate-card {
  border-top: 8px solid #16a34a;
  animation: popScale 0.25s ease-out;
}

.gate-rejected .gate-card {
  border-top: 8px solid #dc2626;
  animation: shakeCard 0.35s ease-in-out;
}

.gate-icon-circle {
  width: 82px;
  height: 82px;
  border-radius: 50%;
  margin: 0 auto 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.approved-circle {
  background: #16a34a;
  box-shadow: 0 10px 24px rgba(22, 163, 74, 0.4);
}

.rejected-circle {
  background: #dc2626;
  box-shadow: 0 10px 24px rgba(220, 38, 38, 0.4);
}

.gate-title {
  font-size: 24px;
  font-weight: 800;
  margin: 8px 0 6px;
  letter-spacing: -0.02em;
}

.gate-holder {
  font-size: 18px;
  font-weight: 600;
  color: #111827;
  margin: 0 0 8px;
}

.gate-reason {
  font-size: 15px;
  font-weight: 500;
  color: #991b1b;
  margin: 0 0 10px;
}

.gate-code {
  display: inline-block;
  background: #f1f5f9;
  color: #334155;
  font-family: monospace;
  font-weight: 700;
  font-size: 14px;
  padding: 4px 12px;
  border-radius: 999px;
  margin-bottom: 6px;
}

.gate-sub {
  font-size: 13px;
  color: #64748b;
  margin: 4px 0 0;
}

.pop-fade-enter-active,
.pop-fade-leave-active {
  transition: opacity 0.2s ease;
}

.pop-fade-enter-from,
.pop-fade-leave-to {
  opacity: 0;
}

@keyframes popScale {
  0% {
    transform: scale(0.86);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes shakeCard {
  0%,
  100% {
    transform: translateX(0);
  }
  20%,
  60% {
    transform: translateX(-10px);
  }
  40%,
  80% {
    transform: translateX(10px);
  }
}
</style>