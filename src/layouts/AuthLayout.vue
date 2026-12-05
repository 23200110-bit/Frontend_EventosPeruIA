<script setup>
import { useRoute } from 'vue-router'
import OfflineBanner from '@/components/layout/OfflineBanner.vue'
import { connection } from '@/stores/connectionStore'

const route = useRoute()
</script>

<template>
  <q-layout view="hHh lpR fFf">
    <q-page-container>
      <OfflineBanner />
      <router-view :key="`${route.fullPath}#${connection.reloadKey}`" />
    </q-page-container>
  </q-layout>
</template>