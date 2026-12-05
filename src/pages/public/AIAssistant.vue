<script setup>
import { nextTick, onMounted, ref } from 'vue'
import { chatService } from '@/services/chatService'
import { chatState, resetChat } from '@/stores/chatStore'
import { date, money } from '@/utils/formatters'

const latest = ref(null)
const suggestions = [
  { icon: 'location_on', text: '¿Qué eventos hay en Lima?' },
  { icon: 'music_note', text: '¿Qué conciertos están disponibles?' },
  { icon: 'local_activity', text: '¿Hay eventos gratuitos en Lima?' }
]

async function scrollToLatest() {
  await nextTick()
  const messages = latest.value?.parentElement
  if (messages) messages.scrollTop = messages.scrollHeight
}

function sourceLabel(source, index) {
  if (typeof source === 'string') return source

  const metadata = source?.metadata || {}
  return (
    source?.title ||
    metadata.title ||
    source?.file_path ||
    source?.filePath ||
    metadata.file_path ||
    source?.path ||
    metadata.path ||
    source?.name ||
    metadata.name ||
    source?.source ||
    metadata.source ||
    `Fuente ${index + 1}`
  )
}

// El RAG no recuerda la conversación: en preguntas cortas ("¿dónde compro entradas a ese evento?")
// se le antepone la pregunta anterior del usuario para que "ese evento" tenga contexto.
function ragQuery(mensaje, state) {
  if (mensaje.length > 80) return mensaje
  // El turno actual ya está en la lista: la pregunta anterior es el penúltimo turno del usuario.
  const previous = state.turns.filter((turn) => turn.role === 'user').slice(-2, -1)[0]
  if (!previous?.text) return mensaje
  return `${previous.text}\n${mensaje}`.slice(0, 2000)
}

// La respuesta principal es la que está respaldada por datos: el RAG solo si encontró fuentes;
// si el catálogo encontró eventos, manda el catálogo y el RAG queda como información adicional.
function composeReply(catalog, rag) {
  const ragHasAnswer = Boolean(rag?.reply) && Array.isArray(rag.sources) && rag.sources.length > 0
  const catalogHasEvents = Boolean(catalog?.eventos?.length)
  if (catalogHasEvents && catalog?.respuesta) {
    return {
      text: catalog.respuesta,
      extra: ragHasAnswer ? rag.reply : '',
      extraTitle: 'Información adicional',
      useRag: ragHasAnswer
    }
  }
  if (ragHasAnswer) return { text: rag.reply, extra: '', extraTitle: '', useRag: true }
  return {
    text: catalog?.respuesta || rag?.reply || 'No se recibió una respuesta.',
    extra: '',
    extraTitle: '',
    useRag: false
  }
}

function failureMessage(result) {
  const reason = result?.reason
  return reason?.message || (typeof reason === 'string' ? reason : '')
}

onMounted(scrollToLatest)

async function send(value = chatState.value.draft) {
  const state = chatState.value
  const mensaje = value.trim()
  if (state.pending || !mensaje || mensaje.length > 2000) return

  state.error = ''
  state.draft = ''
  state.turns.push({ role: 'user', text: mensaje })
  state.pending = true
  void scrollToLatest()

  try {
    if (chatState.value !== state) return
    const [catalogResult, ragResult] = await Promise.allSettled([
      chatService.sendMessage({ mensaje, conversacionId: state.id }),
      chatService.sendRagMessage(ragQuery(mensaje, state))
    ])
    if (chatState.value !== state) return

    const catalog = catalogResult.status === 'fulfilled' ? catalogResult.value : null
    const rag = ragResult.status === 'fulfilled' ? ragResult.value : null
    if (!catalog && !rag) {
      throw new Error(
        [failureMessage(catalogResult), failureMessage(ragResult)]
          .filter(Boolean)
          .join(' ') || 'No se pudieron consultar el catálogo ni la base RAG.'
      )
    }

    if (catalog) state.id = catalog.conversacionId
    const reply = composeReply(catalog, rag)
    state.turns.push({
      role: 'assistant',
      text: reply.text,
      extraTitle: reply.extraTitle,
      extraReply: reply.extra,
      events: catalog?.eventos || [],
      sources: reply.useRag && Array.isArray(rag?.sources) ? rag.sources : []
    })
    if (!catalog || !rag) {
      const failedRequest = catalog ? ragResult : catalogResult
      state.error =
        failureMessage(failedRequest) || 'No se pudo completar una de las consultas.'
    }
  } catch (error) {
    if (chatState.value !== state) return
    state.turns.pop()
    state.draft = mensaje
    state.error = error.message
  } finally {
    state.pending = false
    if (chatState.value === state) void scrollToLatest()
  }
}
</script>

<template>
  <q-page class="container assistant-page">
    <header class="assistant-header">
      <div class="assistant-avatar"><q-icon name="auto_awesome" size="26px" /></div>
      <div>
        <div class="eyebrow">ENCUENTRA TU PRÓXIMO PLAN</div>
        <h1>Asistente IA</h1>
        <p>Eventos, cupos y presupuestos en una conversación.</p>
      </div>
      <q-btn
        outline
        color="white"
        no-caps
        icon="add"
        label="Nueva conversación"
        :disable="chatState.pending || (!chatState.turns.length && !chatState.draft)"
        @click="resetChat"
      />
    </header>

    <section class="assistant-panel" aria-label="Chat de eventos">
      <div class="assistant-messages" role="log" aria-label="Mensajes" aria-live="polite">
        <div class="assistant-turn assistant-turn--bot">
          <div class="assistant-bubble">
            ¡Hola! Puedo ayudarte a buscar eventos del catálogo, consultar sus cupos o calcular
            cuánto gastarían en entradas.
          </div>
        </div>
        <article
          v-for="(turn, index) in chatState.turns"
          :key="index"
          :class="[
            'assistant-turn',
            turn.role === 'user' ? 'assistant-turn--user' : 'assistant-turn--bot'
          ]"
        >
          <span class="assistant-speaker">
            {{ turn.role === 'user' ? 'Tú' : 'Asistente IA' }}
          </span>
          <div class="assistant-bubble">{{ turn.text }}</div>
          <div v-if="turn.extraReply" class="assistant-catalog-reply">
            <strong>{{ turn.extraTitle }}</strong>
            <p>{{ turn.extraReply }}</p>
          </div>
          <details
            v-if="turn.role === 'assistant' && turn.sources?.length"
            class="assistant-sources"
          >
            <summary>Fuentes consultadas ({{ turn.sources.length }})</summary>
            <ul>
              <li v-for="(source, sourceIndex) in turn.sources" :key="sourceIndex">
                {{ sourceLabel(source, sourceIndex) }}
                <small v-if="Number.isFinite(Number(source?.similarity))">
                  · {{ Math.round(Number(source.similarity) * 100) }}% de relevancia
                </small>
              </li>
            </ul>
          </details>
          <div v-if="turn.events?.length" class="assistant-events">
            <router-link
              v-for="event in turn.events"
              :key="event.eventoId"
              :to="'/evento/' + event.eventoId"
              class="assistant-event"
            >
              <q-icon name="confirmation_number" size="22px" color="primary" />
              <div>
                <small>{{ event.categoria }} · {{ date(event.fechaInicio) }}</small>
                <strong>{{ event.nombre }}</strong>
                <span
                  >{{ event.precio === 0 ? 'Gratis' : money(event.precio, event.moneda) }} ·
                  {{ event.cuposDisponibles }} cupos</span
                >
              </div>
              <q-icon name="chevron_right" size="20px" color="primary" />
            </router-link>
          </div>
        </article>
        <div v-if="chatState.pending" class="assistant-loading" role="status">
          <q-spinner color="primary" />
          Consultando el catálogo y RAG…
        </div>
        <div ref="latest" />
      </div>
      <div class="assistant-compose">
        <div v-if="!chatState.turns.length" class="assistant-suggestions">
          <q-btn
            v-for="item in suggestions"
            :key="item.text"
            outline
            color="primary"
            no-caps
            :icon="item.icon"
            :label="item.text"
            :disable="chatState.pending"
            @click="send(item.text)"
          />
        </div>
        <q-banner v-if="chatState.error" class="error" role="alert">{{ chatState.error }}</q-banner>
        <q-form class="assistant-form" @submit="send()">
          <q-input
            v-model="chatState.draft"
            outlined
            label="Pregunta sobre un evento"
            maxlength="2000"
            :disable="chatState.pending"
          />
          <q-btn
            type="submit"
            unelevated
            color="primary"
            no-caps
            icon="send"
            label="Enviar"
            :loading="chatState.pending"
            :disable="!chatState.draft.trim()"
          />
        </q-form>
      </div>
    </section>
  </q-page>
</template>