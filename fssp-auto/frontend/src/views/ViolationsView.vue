<template>
  <div class="violations-view">
    <h1>Нарушения</h1>

    <div v-if="violationsStore.loading" class="loading">Загрузка...</div>
    <div v-else-if="violationsStore.violations.length === 0" class="empty">
      Нарушений не обнаружено
    </div>
    <div v-else class="violations-list">
      <div v-for="(v, i) in violationsStore.violations" :key="i" class="violation-card">
        <div class="violation-header">
          <span class="severity" :class="v.severity || 'medium'">{{ v.severity || 'medium' }}</span>
          <span class="violation-law">{{ v.law }}</span>
        </div>
        <p class="violation-desc">{{ v.desc }}</p>
        <div class="violation-actions">
          <button class="btn-small" @click="generateComplaint(v)">Сформировать жалобу</button>
        </div>
      </div>
    </div>

    <div class="actions">
      <router-link to="/complaints" class="btn">Перейти к жалобам</router-link>
    </div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useViolationsStore } from '../stores/violations.js'

const violationsStore = useViolationsStore()
const router = useRouter()

function generateComplaint(v) {
  router.push({ name: 'Complaints', query: { violation: JSON.stringify(v) } })
}

onMounted(() => {
  violationsStore.loadAll()
})
</script>

<style scoped>
.violations-view { padding: 1rem; }
h1 { color: #cdd6f4; }
.loading, .empty { padding: 2rem; text-align: center; color: #a6adc8; }
.violations-list { display: flex; flex-direction: column; gap: 0.75rem; }
.violation-card { background: #1e1e2e; border: 1px solid #313244; border-left: 4px solid #f38ba8; border-radius: 8px; padding: 1rem; }
.violation-header { display: flex; gap: 0.75rem; align-items: center; margin-bottom: 0.5rem; }
.severity { font-size: 0.65rem; text-transform: uppercase; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 700; }
.severity.high { background: #f38ba8; color: #1e1e2e; }
.severity.medium { background: #f9e2af; color: #1e1e2e; }
.severity.low { background: #a6e3a1; color: #1e1e2e; }
.violation-law { color: #89b4fa; font-size: 0.85rem; }
.violation-desc { color: #cdd6f4; font-size: 0.9rem; margin: 0.3rem 0; }
.violation-actions { margin-top: 0.5rem; }
.btn-small { background: #f38ba8; color: #1e1e2e; border: none; padding: 0.4rem 0.8rem; border-radius: 4px; font-weight: 600; cursor: pointer; font-size: 0.8rem; }
.actions { margin-top: 1.5rem; }
.btn { background: #89b4fa; color: #1e1e2e; padding: 0.6rem 1.2rem; border-radius: 6px; text-decoration: none; font-weight: 600; }

@media (max-width: 640px) {
  .violations-view { padding: 0.5rem; }
  .violation-header { flex-wrap: wrap; gap: 0.4rem; }
}
</style>
