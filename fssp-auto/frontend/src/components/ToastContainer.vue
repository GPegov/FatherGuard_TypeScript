<template>
  <div class="toast-container">
    <TransitionGroup name="toast">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">
        {{ t.message }}
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { useToast } from '../composables/useToast.js'
const { toasts } = useToast()
</script>

<style scoped>
.toast-container {
  position: fixed; top: 1rem; right: 1rem; z-index: 9999;
  display: flex; flex-direction: column; gap: 0.5rem;
  max-width: 400px; width: calc(100% - 2rem);
}
.toast {
  padding: 0.75rem 1rem; border-radius: 8px; font-size: 0.85rem;
  font-weight: 500; box-shadow: 0 4px 20px rgba(0,0,0,0.4);
  color: #1e1e2e; word-break: break-word;
}
.toast.info { background: #89b4fa; }
.toast.success { background: #a6e3a1; }
.toast.warn { background: #f9e2af; }
.toast.error { background: #f38ba8; }

.toast-enter-active { transition: all 0.3s ease; }
.toast-leave-active { transition: all 0.2s ease; }
.toast-enter-from { opacity: 0; transform: translateX(100px); }
.toast-leave-to { opacity: 0; transform: translateX(100px); }

@media (max-width: 640px) {
  .toast-container { left: 0.5rem; right: 0.5rem; max-width: none; width: auto; }
}
</style>
