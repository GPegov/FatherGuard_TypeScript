<template>
  <Teleport to="body">
    <div v-if="visible" class="modal-overlay" @click.self="cancel">
      <div class="modal-card">
        <h3>{{ title }}</h3>
        <p>{{ message }}</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" @click="cancel">Отмена</button>
          <button class="btn" :class="{ 'btn-danger': danger }" @click="confirm">{{ confirmText }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
const props = defineProps({
  visible: Boolean,
  title: { type: String, default: 'Подтверждение' },
  message: { type: String, default: 'Вы уверены?' },
  confirmText: { type: String, default: 'Подтвердить' },
  danger: Boolean,
})
const emit = defineEmits(['confirm', 'cancel'])
function confirm() { emit('confirm') }
function cancel() { emit('cancel') }
</script>

<style scoped>
.modal-overlay {
  position: fixed; inset: 0; background: rgba(0,0,0,0.6);
  display: flex; align-items: center; justify-content: center;
  z-index: 9000; padding: 1rem;
}
.modal-card {
  background: #1e1e2e; border: 1px solid #313244; border-radius: 12px;
  padding: 1.5rem; max-width: 420px; width: 100%;
}
.modal-card h3 { color: #cdd6f4; margin-bottom: 0.5rem; }
.modal-card p { color: #a6adc8; font-size: 0.9rem; margin-bottom: 1.5rem; }
.modal-actions { display: flex; gap: 0.75rem; justify-content: flex-end; }
.btn { padding: 0.5rem 1rem; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 0.85rem; border: none; }
.btn-secondary { background: #45475a; color: #cdd6f4; }
.btn-danger { background: #f38ba8; color: #1e1e2e; }
</style>
