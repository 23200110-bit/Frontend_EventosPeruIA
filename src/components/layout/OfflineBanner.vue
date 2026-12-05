<script setup>
import { connection } from '@/stores/connectionStore'
</script>

<template>
  <transition name="offline-slide">
    <div v-if="!connection.online" class="offline-banner" role="alert" aria-live="assertive">
      <q-icon name="wifi_off" size="24px" class="offline-banner__icon" aria-hidden="true" />
      <div class="offline-banner__text">
        <strong>Sin conexión a internet</strong>
        <span>Revisa tu wifi o tus datos. Volveremos a cargar automáticamente cuando te reconectes.</span>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.offline-banner {
  position: sticky;
  top: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px auto 0;
  max-width: 1190px;
  width: calc(100% - 32px);
  padding: 12px 16px;
  border-radius: 14px;
  background: #fdecec;
  border: 1px solid #f3a6a6;
  color: #8f1d1d;
  box-shadow: 0 8px 24px -12px #0006;
}
.offline-banner__icon { flex-shrink: 0; color: #b91c1c; }
.offline-banner__text { display: grid; gap: 2px; font-size: 14px; line-height: 1.4; }
.offline-banner__text strong { font-size: 15px; }
.body--dark .offline-banner {
  background: #3b1219;
  border-color: #7f2a33;
  color: #fecaca;
}
.body--dark .offline-banner__icon { color: #fca5a5; }
.offline-slide-enter-active,
.offline-slide-leave-active { transition: opacity 0.2s, transform 0.2s; }
.offline-slide-enter-from,
.offline-slide-leave-to { opacity: 0; transform: translateY(-8px); }
</style>
