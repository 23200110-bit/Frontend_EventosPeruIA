<script setup>
import { onMounted, ref } from 'vue'
import { eventService } from '@/services/eventService'
import { date, money } from '@/utils/formatters'

// Eventos publicados por organizadores que esperan la decisión del administrador.
const emit = defineEmits(['decide', 'count'])

const rows = ref([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const page = ref(1)
const PAGE_SIZE = 10

async function load(p = page.value) {
  loading.value = true
  error.value = ''
  try {
    const res = await eventService.adminGetEvents({
      moderacion: 'PendienteRevision',
      pagina: p,
      tamanoPagina: PAGE_SIZE
    })
    rows.value = res?.resultados || []
    total.value = res?.total || 0
    page.value = res?.pagina || p
    emit('count', total.value)
  } catch (e) {
    error.value = e.message
    rows.value = []
  } finally {
    loading.value = false
  }
}

onMounted(() => load(1))
defineExpose({ refresh: () => load() })
</script>

<template>
  <div>
    <p class="muted" style="margin-top: 0">
      Los eventos nuevos no se venden ni aparecen en el catálogo hasta que los apruebes. Si rechazas
      uno, el organizador recibe el motivo por notificación y correo, y puede corregirlo.
    </p>

    <q-banner v-if="error" class="error" role="alert">{{ error }}</q-banner>
    <div v-if="loading" class="empty"><q-spinner /> Cargando…</div>
    <div v-else-if="!rows.length && !error" class="empty">No hay eventos pendientes de revisión.</div>

    <div class="review-list">
      <article v-for="ev in rows" :key="ev.eventoId" class="review-card">
        <img v-if="ev.imagenUrl" :src="ev.imagenUrl" :alt="ev.nombre" class="review-img" />
        <div v-else class="review-img review-img--empty"><q-icon name="event" size="32px" /></div>

        <div class="review-body">
          <h3>{{ ev.nombre }}</h3>
          <div class="muted">
            Organizador: {{ ev.organizadorNombre || `#${ev.organizadorId}` }} ·
            {{ ev.fechaInicio ? date(ev.fechaInicio) : 'Sin fecha' }} · {{ ev.ciudad }}
          </div>
          <div class="muted">{{ ev.direccion }} · {{ Number(ev.precio) > 0 ? money(ev.precio) : 'Gratis' }}</div>
          <p class="review-desc">{{ ev.descripcion }}</p>
        </div>

        <div class="review-actions">
          <q-btn
            unelevated
            no-caps
            color="positive"
            icon="check_circle"
            label="Aprobar"
            @click="emit('decide', { event: ev, accion: 'Aprobar' })"
          />
          <q-btn
            outline
            no-caps
            color="negative"
            icon="block"
            label="Rechazar"
            @click="emit('decide', { event: ev, accion: 'Rechazar' })"
          />
        </div>
      </article>
    </div>

    <div v-if="total > PAGE_SIZE" class="review-pager">
      <q-pagination
        :model-value="page"
        :max="Math.ceil(total / PAGE_SIZE)"
        direction-links
        @update:model-value="load"
      />
    </div>
  </div>
</template>

<style scoped>
.review-list { display: grid; gap: 14px; }
.review-card {
  display: grid;
  grid-template-columns: 120px 1fr auto;
  gap: 16px;
  align-items: start;
  padding: 14px;
  border: 1px solid var(--border-color);
  border-radius: 16px;
  background: var(--bg-primary);
  color: var(--text-primary);
}
.review-img { width: 120px; height: 90px; object-fit: cover; border-radius: 12px; }
.review-img--empty { display: grid; place-items: center; background: var(--bg-tertiary); color: var(--text-secondary); }
.review-body h3 { margin: 0 0 4px; font-size: 1.1rem; color: var(--text-primary); }
.review-body .muted { color: var(--text-secondary); }
.review-desc {
  margin: 8px 0 0;
  color: var(--text-primary);
  white-space: pre-line;
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.review-actions { display: flex; flex-direction: column; gap: 8px; }
.review-pager { display: flex; justify-content: center; margin-top: 16px; }
@media (max-width: 640px) {
  .review-card { grid-template-columns: 1fr; }
  .review-img { width: 100%; height: 160px; }
  .review-actions { flex-direction: row; }
}
</style>
