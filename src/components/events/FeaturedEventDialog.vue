<script setup>
import { computed } from 'vue'
import { shortDate } from '@/utils/formatters'

const props = defineProps({
  event: {
    type: Object,
    required: true
  }
})

const open = defineModel({ type: Boolean, required: true })

const eventLocation = computed(() =>
  [props.event.venue, props.event.city].filter(Boolean).join(' · ')
)
</script>

<template>
  <q-dialog v-model="open" aria-labelledby="featured-event-title">
    <q-card
      class="featured-event"
      style="width: 880px; max-width: calc(100vw - 32px)"
    >
      <q-btn
        autofocus
        round
        unelevated
        color="dark"
        text-color="white"
        icon="close"
        aria-label="Cerrar anuncio"
        class="featured-event__close"
        @click="open = false"
      />

      <router-link
        :to="{ name: 'event-detail', params: { id: event.id } }"
        class="featured-event__link"
        @click="open = false"
      >
        <q-img
          :src="event.imageUrl"
          fit="cover"
          alt=""
          class="featured-event__image"
        >
          <template #error>
            <div class="absolute-full flex flex-center bg-grey-10 text-white">
              Portada no disponible
            </div>
          </template>
        </q-img>

        <q-card-section class="featured-event__copy">
          <p class="featured-event__label">Evento destacado</p>

          <h2 id="featured-event-title" class="featured-event__title">
            {{ event.name }}
            <q-icon
              name="arrow_outward"
              size="20px"
              class="featured-event__arrow"
              aria-hidden="true"
            />
          </h2>

          <div class="featured-event__details">
            <p>
              <q-icon name="event" size="18px" aria-hidden="true" />
              {{ shortDate(event.startDate) }}
            </p>
            <p v-if="eventLocation">
              <q-icon name="place" size="18px" aria-hidden="true" />
              {{ eventLocation }}
            </p>
          </div>
        </q-card-section>
      </router-link>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.featured-event {
  position: relative;
  border-radius: 22px;
  overflow: hidden;
  background: #161326;
  color: #fff;
}

.featured-event__close {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 1;
}

.featured-event__link {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  align-items: stretch;
  color: inherit;
  text-decoration: none;
}

.featured-event__link:focus-visible {
  outline: 3px solid #d0c3ff;
  outline-offset: -4px;
}

.featured-event__image {
  min-height: min(420px, 65dvh);
  background: #0c0a14;
}

.featured-event__copy {
  align-self: center;
  padding: 48px 36px 36px;
}

.featured-event__label {
  margin: 0 0 12px;
  color: #d0c3ff;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.featured-event__title {
  margin: 0;
  font-size: clamp(1.5rem, 3vw, 2.3rem);
  font-weight: 800;
  line-height: 1.1;
  overflow-wrap: anywhere;
}

.featured-event__arrow {
  margin-left: 4px;
  vertical-align: middle;
  color: #d0c3ff;
}

.featured-event__link:hover .featured-event__arrow {
  color: #fff;
}

.featured-event__details {
  display: grid;
  gap: 8px;
  margin: 18px 0 0;
  color: #e0dced;
}

.featured-event__details p {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0;
}

.featured-event__details .q-icon {
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .featured-event__link {
    grid-template-columns: 1fr;
  }

  .featured-event__image {
    min-height: min(260px, 38dvh);
  }

  .featured-event__copy {
    padding: 22px;
  }

  .featured-event__details {
    margin: 14px 0 0;
  }
}
</style>
