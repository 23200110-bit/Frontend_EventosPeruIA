<script setup>
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FeaturedEventDialog from '@/components/events/FeaturedEventDialog.vue'
import AppFooter from '@/components/layout/AppFooter.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import OfflineBanner from '@/components/layout/OfflineBanner.vue'
import { useFeaturedEvent } from '@/composables/useFeaturedEvent'
import { session } from '@/stores/authStore'
import { connection } from '@/stores/connectionStore'

const route = useRoute()
const router = useRouter()
const { featuredEvent, showFeaturedEvent } = useFeaturedEvent(route)

watch(
  () => session.token,
  (token) => {
    if (!token && route.meta.auth) {
      router.replace({ path: '/login', query: { next: route.fullPath } })
    }
  }
)
</script>

<template>
  <q-layout view="hHh lpR fFf">
    <AppHeader />

    <q-page-container>
      <OfflineBanner />
      <!-- Al reconectarse cambia reloadKey y la pantalla vuelve a cargar sus datos -->
      <router-view :key="`${route.fullPath}#${connection.reloadKey}`" />
    </q-page-container>

    <AppFooter />

    <FeaturedEventDialog
      v-if="featuredEvent"
      v-model="showFeaturedEvent"
      :event="featuredEvent"
    />
  </q-layout>
</template>
