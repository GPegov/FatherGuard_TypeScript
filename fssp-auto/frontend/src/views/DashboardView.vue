<template>
  <div class="dashboard">
    <div v-if="chronicleStore.loading" class="loading">
      <SkeletonLoader height="80px" v-for="i in 5" :key="i" style="margin-bottom:0.5rem" />
    </div>
    <div v-else-if="chronicleStore.error" class="error">Ошибка: {{ chronicleStore.error }}</div>
    <template v-else>
      <section class="stats-row">
        <div class="stat-card">
          <span class="stat-num">{{ chronicleStore.statistics.total || '--' }}</span>
          <span class="stat-label">Записей</span>
        </div>
        <div class="stat-card warn">
          <span class="stat-num">{{ violationsStore.unresolvedViolations.length }}</span>
          <span class="stat-label">Нарушений</span>
        </div>
        <div class="stat-card">
          <span class="stat-num">{{ chronicleStore.statistics.totalAmounts?.toLocaleString('ru-RU') || '--' }}</span>
          <span class="stat-label">Сумма (руб.)</span>
        </div>
        <div class="stat-card">
          <span class="stat-num">{{ chronicleStore.statistics.uniqueExecProds || '--' }}</span>
          <span class="stat-label">ИП</span>
        </div>
        <div class="stat-card">
          <span class="stat-num">{{ chronicleStore.statistics.uniqueOfficers || '--' }}</span>
          <span class="stat-label">Долж. лиц</span>
        </div>
      </section>

      <section class="latest">
        <h2>Последние события</h2>
        <div class="entry-list">
          <div v-for="entry in chronicleStore.latestEntries" :key="entry.id" class="entry-card">
            <div class="entry-date">{{ formatDate(entry.date) }}</div>
            <div class="entry-type" :class="entry.type">{{ typeLabel(entry.type) }}</div>
            <div class="entry-body">
              <div class="entry-from">{{ entry.from }}</div>
              <div class="entry-topic">{{ entry.topic }}</div>
            </div>
          </div>
        </div>
      </section>

      <section class="actions">
        <router-link to="/documents" class="btn">+ Новый документ</router-link>
        <router-link to="/chronicle" class="btn">Хронология</router-link>
        <router-link to="/violations" class="btn">Нарушения</router-link>
        <router-link to="/complaints" class="btn">Жалобы</router-link>
      </section>
    </template>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import { useChronicleStore } from '../stores/chronicle.js'
import { useViolationsStore } from '../stores/violations.js'
import SkeletonLoader from '../components/SkeletonLoader.vue'

const chronicleStore = useChronicleStore()
const violationsStore = useViolationsStore()

function typeLabel(type) {
  const map = { response: 'Ответ', complaint: 'Жалоба', cover_letter: 'Сопроводительное', payment: 'Платёж', execution_action: 'Исп. действие', decision: 'Постановление' }
  return map[type] || type
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-')
  return `${d}.${m}.${y}`
}

onMounted(async () => {
  await chronicleStore.loadAll()
  await violationsStore.loadAll()
})
</script>

<style scoped>
.dashboard { padding: 1rem; }
.loading, .error { padding: 2rem; text-align: center; font-size: 1.2rem; }
.error { color: #d32f2f; }
.stats-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 0.75rem; margin-bottom: 1.5rem; }
.stat-card { background: #1e1e2e; border-radius: 8px; padding: 1rem; text-align: center; border: 1px solid #313244; }
.stat-card.warn { border-color: #f38ba8; }
.stat-num { display: block; font-size: 1.6rem; font-weight: 700; color: #cdd6f4; }
.stat-label { font-size: 0.75rem; color: #a6adc8; text-transform: uppercase; letter-spacing: 0.5px; }
.latest h2 { color: #cdd6f4; margin-bottom: 0.75rem; }
.entry-list { display: flex; flex-direction: column; gap: 0.5rem; }
.entry-card { background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 0.75rem; display: flex; gap: 0.75rem; align-items: flex-start; }
.entry-date { color: #89b4fa; font-weight: 600; white-space: nowrap; min-width: 80px; }
.entry-type { font-size: 0.65rem; text-transform: uppercase; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 600; white-space: nowrap; background: #313244; color: #a6adc8; }
.entry-type.complaint { background: #f38ba8; color: #1e1e2e; }
.entry-type.response { background: #a6e3a1; color: #1e1e2e; }
.entry-type.cover_letter { background: #89b4fa; color: #1e1e2e; }
.entry-type.decision { background: #cba6f7; color: #1e1e2e; }
.entry-body { flex: 1; min-width: 0; }
.entry-from { font-size: 0.8rem; color: #a6adc8; margin-bottom: 0.2rem; }
.entry-topic { color: #cdd6f4; }
.actions { display: flex; gap: 0.75rem; margin-top: 1.5rem; flex-wrap: wrap; }
.btn { background: #89b4fa; color: #1e1e2e; padding: 0.6rem 1.2rem; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 0.9rem; }
.btn:hover { background: #74c7ec; }

@media (max-width: 640px) {
  .dashboard { padding: 0.5rem; }
  .stats-row { grid-template-columns: repeat(2, 1fr); gap: 0.5rem; }
  .stat-card { padding: 0.75rem; }
  .stat-num { font-size: 1.2rem; }
  .entry-card { flex-wrap: wrap; gap: 0.5rem; }
  .entry-date { min-width: auto; font-size: 0.85rem; }
  .entry-body { width: 100%; }
  .actions { flex-direction: column; }
  .btn { text-align: center; }
}
</style>
