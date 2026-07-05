<template>
  <div class="skeleton" :style="{ height, width }"></div>
</template>

<script setup>
const props = defineProps({
  height: { type: String, default: '1rem' },
  width: { type: String, default: '100%' },
})
</script>

<style scoped>
.skeleton {
  background: linear-gradient(90deg, #313244 25%, #45475a 50%, #313244 75%);
  background-size: 200% 100%;
  border-radius: 4px;
  animation: shimmer 1.5s infinite;
}
@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
</style>
