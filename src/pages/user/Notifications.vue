<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { userService } from '@/services/userService'
import { session } from '@/stores/authStore'
import { setUnreadFromList } from '@/stores/notificationStore'

const router = useRouter()
const items = ref([])
const busy = ref(true)
const error = ref('')
const filter = ref('todas')
const markingAll = ref(false)

// Tipo visual del aviso según su título (la API no envía un tipo detallado).
const KINDS = [
  { test: /no fue aprobado|rechaz/i, icon: 'block', tone: 'danger', label: 'No aprobado' },
  { test: /fue aprobado/i, icon: 'verified', tone: 'success', label: 'Aprobado' },
  { test: /cancelad/i, icon: 'event_busy', tone: 'danger', label: 'Cancelación' },
  { test: /retirado|suspendido/i, icon: 'gavel', tone: 'danger', label: 'Moderación' },
  { test: /por revisar/i, icon: 'fact_check', tone: 'brand', label: 'Por revisar' },
  { test: /cambios|actualizaci/i, icon: 'update', tone: 'warning', label: 'Cambio en el evento' },
  { test: /entrada|compra/i, icon: 'confirmation_number', tone: 'brand', label: 'Entradas' }
]
const DEFAULT_KIND = { icon: 'notifications', tone: 'brand', label: 'Aviso' }

function kindOf(item) {
  return KINDS.find((k) => k.test.test(item.title || '')) || DEFAULT_KIND
}

// A dónde lleva el aviso al abrirlo.
function targetOf(item) {
  const kind = kindOf(item)
  if (kind.label === 'Por revisar') return session.user?.isAdministrator ? '/admin' : null
  if (['Aprobado', 'No aprobado', 'Moderación'].includes(kind.label)) return '/organizador/mis-eventos'
  if (['Cancelación', 'Cambio en el evento', 'Entradas'].includes(kind.label)) return '/entradas'
  return null
}

const unreadCount = computed(() => items.value.filter((n) => !n.read).length)
const visible = computed(() =>
  filter.value === 'sin-leer' ? items.value.filter((n) => !n.read) : items.value
)

// Agrupa por día: Hoy, Ayer, Esta semana, Anteriores.
const groups = computed(() => {
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const today = startOfDay(new Date())
  const DAY = 864e5
  const order = ['Hoy', 'Ayer', 'Esta semana', 'Anteriores']
  const map = Object.fromEntries(order.map((k) => [k, []]))
  for (const item of visible.value) {
    const d = new Date(item.createdAt)
    const diff = Number.isNaN(d.getTime()) ? Infinity : today - startOfDay(d)
    const key = diff <= 0 ? 'Hoy' : diff <= DAY ? 'Ayer' : diff <= 6 * DAY ? 'Esta semana' : 'Anteriores'
    map[key].push(item)
  }
  return order.filter((k) => map[k].length).map((k) => ({ label: k, items: map[k] }))
})

const timeFmt = new Intl.DateTimeFormat('es-PE', { hour: 'numeric', minute: '2-digit' })
const dateFmt = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

function when(value) {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'Ahora'
  if (mins < 60) return `Hace ${mins} min`
  if (mins < 24 * 60 && new Date().getDate() === d.getDate()) return `Hoy, ${timeFmt.format(d)}`
  return dateFmt.format(d)
}

async function load() {
  busy.value = true
  error.value = ''
  try {
    const data = await userService.getNotifications()
    items.value = Array.isArray(data) ? data : []
    setUnreadFromList(items.value)
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

async function mark(item) {
  if (item.read) return
  try {
    await userService.markNotificationRead(item.id)
    item.read = true
    setUnreadFromList(items.value)
  } catch (e) {
    error.value = e.message
  }
}

async function markAll() {
  markingAll.value = true
  try {
    for (const item of items.value.filter((n) => !n.read)) await mark(item)
  } finally {
    markingAll.value = false
  }
}

async function open(item) {
  await mark(item)
  const to = targetOf(item)
  if (to) router.push(to)
}

onMounted(load)
</script>

<template>
  <q-page class="container notif-page">
    <div class="eyebrow">TU CUENTA</div>
    <h1 class="page-heading">Tus notificaciones</h1>
    <p>Novedades sobre tus eventos, en un solo lugar.</p>

    <section class="notif-panel">
      <header class="notif-toolbar">
        <div class="notif-filters" role="tablist" aria-label="Filtrar notificaciones">
          <button
            type="button"
            role="tab"
            :aria-selected="filter === 'todas'"
            :class="['notif-chip', { 'is-active': filter === 'todas' }]"
            @click="filter = 'todas'"
          >
            Todas <span class="notif-chip__count">{{ items.length }}</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="filter === 'sin-leer'"
            :class="['notif-chip', { 'is-active': filter === 'sin-leer' }]"
            @click="filter = 'sin-leer'"
          >
            Sin leer <span class="notif-chip__count">{{ unreadCount }}</span>
          </button>
        </div>
        <q-btn
          v-if="unreadCount > 0"
          flat
          no-caps
          dense
          icon="done_all"
          label="Marcar todas como leídas"
          class="notif-markall"
          :loading="markingAll"
          @click="markAll"
        />
      </header>

      <q-banner v-if="error" class="error" role="alert">{{ error }}</q-banner>

      <div v-if="busy" class="notif-state">
        <q-spinner size="28px" />
        <span>Cargando tus notificaciones…</span>
      </div>

      <div v-else-if="!visible.length && !error" class="notif-state">
        <q-icon name="notifications_none" size="44px" />
        <strong>{{ filter === 'sin-leer' ? 'Estás al día' : 'Aún no tienes notificaciones' }}</strong>
        <span>
          {{
            filter === 'sin-leer'
              ? 'No tienes avisos pendientes por leer.'
              : 'Aquí verás cambios en tus eventos, entradas y decisiones de moderación.'
          }}
        </span>
      </div>

      <template v-else>
        <div v-for="group in groups" :key="group.label" class="notif-group">
          <h2 class="notif-group__title">{{ group.label }}</h2>
          <ul class="notif-list">
            <li
              v-for="item in group.items"
              :key="item.id"
              :class="['notif-item', `tone-${kindOf(item).tone}`, { 'is-unread': !item.read }]"
            >
              <button type="button" class="notif-item__main" @click="open(item)">
                <span class="notif-icon" aria-hidden="true">
                  <q-icon :name="kindOf(item).icon" size="22px" />
                </span>
                <span class="notif-body">
                  <span class="notif-meta">
                    <span class="notif-kind">{{ kindOf(item).label }}</span>
                    <span class="notif-time">{{ when(item.createdAt) }}</span>
                  </span>
                  <span class="notif-title">{{ item.title }}</span>
                  <span class="notif-message">{{ item.message }}</span>
                </span>
                <span v-if="!item.read" class="notif-dot" aria-label="Sin leer" />
              </button>
              <q-btn
                v-if="!item.read"
                flat
                round
                dense
                size="sm"
                icon="done"
                class="notif-item__read"
                aria-label="Marcar como leída"
                @click.stop="mark(item)"
              >
                <q-tooltip>Marcar como leída</q-tooltip>
              </q-btn>
            </li>
          </ul>
        </div>
      </template>
    </section>
  </q-page>
</template>

<style scoped>
.notif-page {
  --notif-brand: #5038b9;
  --notif-success: #15803d;
  --notif-warning: #b45309;
  --notif-danger: #b91c1c;
}
.body--dark .notif-page {
  --notif-brand: #b4a5ff;
  --notif-success: #4ade80;
  --notif-warning: #fbbf24;
  --notif-danger: #fca5a5;
}

.notif-panel {
  max-width: 860px;
  margin-top: 8px;
  padding: 20px;
  border-radius: 22px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  box-shadow: 0 1px 2px #231b3c0d, 0 18px 40px -20px #0a1f6b59;
  color: var(--text-primary);
}

/* ---- Barra superior: filtros y marcar todas ---- */
.notif-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.notif-filters { display: flex; gap: 8px; }
.notif-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.notif-chip:hover { border-color: var(--notif-brand); }
.notif-chip.is-active {
  background: var(--notif-brand);
  border-color: var(--notif-brand);
  color: #fff;
}
.body--dark .notif-chip.is-active { color: #15131f; }
.notif-chip__count {
  min-width: 22px;
  padding: 3px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 14%, transparent);
  font-size: 12px;
  text-align: center;
}
.notif-markall { color: var(--notif-brand); font-weight: 600; }

/* ---- Grupos por fecha ---- */
.notif-group + .notif-group { margin-top: 10px; }
.notif-group__title {
  margin: 14px 4px 8px;
  font-family: var(--font-lead, inherit);
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  line-height: 1.2;
  color: var(--text-secondary);
}
.notif-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }

/* ---- Cada aviso ---- */
.notif-item {
  --tone: var(--notif-brand);
  position: relative;
  display: flex;
  align-items: flex-start;
  border-radius: 16px;
  border: 1px solid var(--border-color);
  background: var(--bg-primary);
  transition: border-color 0.15s, box-shadow 0.15s;
}
.notif-item.tone-success { --tone: var(--notif-success); }
.notif-item.tone-warning { --tone: var(--notif-warning); }
.notif-item.tone-danger { --tone: var(--notif-danger); }
.notif-item:hover {
  border-color: color-mix(in srgb, var(--tone) 55%, var(--border-color));
  box-shadow: 0 6px 18px -10px color-mix(in srgb, var(--tone) 60%, transparent);
}
.notif-item.is-unread {
  background: color-mix(in srgb, var(--tone) 6%, var(--bg-primary));
  border-left: 4px solid var(--tone);
}

.notif-item__main {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 14px 16px;
  min-width: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 16px;
}
.notif-item__main:focus-visible { outline: 2px solid var(--tone); outline-offset: 2px; }

.notif-icon {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--tone) 14%, transparent);
  color: var(--tone);
}

.notif-body { display: grid; gap: 3px; min-width: 0; }
.notif-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.notif-kind {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--tone);
}
.notif-time { font-size: 12px; color: var(--text-secondary); }
.notif-title {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--text-primary);
}
.notif-item:not(.is-unread) .notif-title { font-weight: 600; }
.notif-message {
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.notif-dot {
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--tone);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tone) 18%, transparent);
}
.notif-item__read {
  margin: 12px 10px 0 -6px;
  color: var(--text-secondary);
}

/* ---- Cargando / vacío ---- */
.notif-state {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 48px 16px;
  text-align: center;
  color: var(--text-secondary);
}
.notif-state strong { font-size: 17px; color: var(--text-primary); }

@media (max-width: 600px) {
  .notif-panel { padding: 14px; }
  .notif-item__main { padding: 12px; gap: 10px; }
  .notif-icon { width: 36px; height: 36px; }
  .notif-title { font-size: 15px; }
}
</style>
