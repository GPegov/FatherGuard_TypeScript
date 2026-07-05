<template>
  <div class="chronicle">
    <h1>Хронология</h1>

    <div class="filters">
      <input v-model="search" placeholder="Поиск..." class="filter-input" />
      <select v-model="filterType" class="filter-select">
        <option value="">Все типы</option>
        <option value="response">Ответ</option>
        <option value="cover_letter">Сопроводительное</option>
        <option value="complaint">Жалоба</option>
        <option value="payment">Платёж</option>
        <option value="execution_action">Действие ИП</option>
      </select>
      <select v-model="filterDirection" class="filter-select">
        <option value="">Все направления</option>
        <option value="incoming">Входящие</option>
        <option value="outgoing">Исходящие</option>
      </select>
    </div>

    <div v-if="chronicleStore.loading" class="loading">
      <SkeletonLoader height="60px" v-for="i in 8" :key="i" style="margin-bottom:0.4rem" />
    </div>
    <div v-else>
      <div v-for="group in filteredGroups" :key="group.year" class="year-group">
        <h2 class="year-header">{{ group.year }}</h2>
        <div class="entry-list">
          <div v-for="entry in group.entries" :key="entry.id" class="entry-card" @click="$router.push(`/chronicle/${entry.id}`)">
            <div class="entry-meta">
              <div class="entry-date">{{ formatDate(entry.date) }}</div>
              <div class="entry-type" :class="entry.type">{{ typeLabel(entry.type) }}</div>
            </div>
            <div class="entry-body">
              <div class="entry-from">{{ entry.from }}</div>
              <div class="entry-topic">{{ entry.topic }}</div>
              <div v-if="entry.officer" class="entry-officer">{{ entry.officer }}</div>
              <div v-if="entry.amount != null" class="entry-amount">{{ entry.amount.toLocaleString('ru-RU') }} руб.</div>
              <div class="entry-summary">{{ entry.summary }}</div>
              <div class="entry-tags">
                <span v-for="tag in entry.tags" :key="tag" class="tag">{{ tag }}</span>
              </div>
            </div>
            <button class="btn-delete" @click.stop="confirmDelete(entry)" title="Удалить запись">🗑️</button>
          </div>
        </div>
      </div>
    </div>

    <ConfirmModal
      :visible="modalVisible"
      title="Удалить запись"
      :message="`Удалить запись от ${modalEntry ? formatDate(modalEntry.date) : ''}? Это действие нельзя отменить.`"
      confirmText="Удалить"
      :danger="true"
      @confirm="doDelete"
      @cancel="modalVisible = false"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useChronicleStore } from '../stores/chronicle.js'
import { useDebounce } from '../composables/useDebounce.js'
import { useToast } from '../composables/useToast.js'
import SkeletonLoader from '../components/SkeletonLoader.vue'
import ConfirmModal from '../components/ConfirmModal.vue'

const chronicleStore = useChronicleStore()
const { toast } = useToast()

const search = ref('')
const filterType = ref('')
const filterDirection = ref('')
const debouncedSearch = useDebounce(search, 300)

const modalVisible = ref(false)
const modalEntry = ref(null)

function typeLabel(type) {
  const map = { response: 'Ответ', complaint: 'Жалоба', cover_letter: 'Сопроводительное', payment: 'Платёж', execution_action: 'Исп. действие', decision: 'Постановление' }
  return map[type] || type
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-')
  return `${d}.${m}.${y}`
}

function confirmDelete(entry) {
  modalEntry.value = entry
  modalVisible.value = true
}

async function doDelete() {
  if (!modalEntry.value) return
  const entry = modalEntry.value
  modalVisible.value = false
  modalEntry.value = null
  try {
    await chronicleStore.removeEntry(entry.id)
    toast(`Запись от ${formatDate(entry.date)} удалена`, 'success', 5000)
  } catch {
    toast('Ошибка при удалении', 'error')
  }
}

const filteredGroups = computed(() => {
  let filtered = chronicleStore.getFiltered({
    type: filterType.value || undefined,
    direction: filterDirection.value || undefined,
    search: debouncedSearch.value || undefined,
  })

  const groups = {}
  for (const entry of filtered) {
    const year = entry.date?.slice(0, 4)
    if (!year) continue
    if (!groups[year]) groups[year] = []
    groups[year].push(entry)
  }
  return Object.keys(groups).sort().reverse().map(year => ({
    year,
    entries: groups[year],
  }))
})

onMounted(() => {
  chronicleStore.loadAll()
})
</script>

<style scoped>
.chronicle { padding: 1rem; }
h1 { color: #cdd6f4; margin-bottom: 1rem; }
.loading { padding: 2rem; text-align: center; }
.filters { display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap; }
.filter-input, .filter-select { background: #1e1e2e; border: 1px solid #313244; color: #cdd6f4; padding: 0.5rem; border-radius: 6px; font-size: 0.9rem; }
.filter-input { flex: 1; min-width: 150px; }
.filter-select { min-width: 140px; }
.year-group { margin-bottom: 2rem; }
.year-header { color: #89b4fa; font-size: 1.3rem; border-bottom: 1px solid #313244; padding-bottom: 0.3rem; margin-bottom: 0.75rem; }
.entry-list { display: flex; flex-direction: column; gap: 0.5rem; }
.entry-card { background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 0.75rem; display: flex; gap: 0.75rem; align-items: flex-start; cursor: pointer; transition: border-color 0.15s; }
.entry-card:hover { border-color: #89b4fa; }
.entry-meta { display: flex; flex-direction: column; gap: 0.4rem; min-width: 150px; flex-shrink: 0; }
.entry-date { color: #89b4fa; font-weight: 600; white-space: nowrap; }
.entry-type { font-size: 0.65rem; text-transform: uppercase; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 600; white-space: nowrap; width: fit-content; background: #313244; color: #a6adc8; }
.entry-type.complaint { background: #f38ba8; color: #1e1e2e; }
.entry-type.response { background: #a6e3a1; color: #1e1e2e; }
.entry-type.cover_letter { background: #89b4fa; color: #1e1e2e; }
.entry-type.payment { background: #f9e2af; color: #1e1e2e; }
.entry-type.decision { background: #cba6f7; color: #1e1e2e; }
.entry-body { flex: 1; min-width: 0; }
.entry-from { font-size: 0.8rem; color: #a6adc8; }
.entry-topic { color: #cdd6f4; font-weight: 600; margin: 0.2rem 0; }
.entry-officer { font-size: 0.8rem; color: #fab387; }
.entry-amount { font-size: 0.85rem; color: #f9e2af; font-weight: 600; }
.entry-summary { font-size: 0.8rem; color: #bac2de; margin-top: 0.3rem; }
.entry-tags { display: flex; gap: 0.3rem; flex-wrap: wrap; margin-top: 0.4rem; }
.tag { font-size: 0.65rem; background: #313244; color: #a6adc8; padding: 0.15rem 0.4rem; border-radius: 3px; }
.btn-delete { background: none; border: 1px solid #45475a; color: #6c7086; cursor: pointer; border-radius: 4px; padding: 0.2rem 0.4rem; font-size: 0.8rem; line-height: 1; flex-shrink: 0; }
.btn-delete:hover { border-color: #f38ba8; color: #f38ba8; }

@media (max-width: 640px) {
  .chronicle { padding: 0.5rem; }
  .filters { flex-direction: column; gap: 0.4rem; }
  .filter-input, .filter-select { min-width: 0; width: 100%; }
  .entry-card { flex-wrap: wrap; gap: 0.4rem; }
  .entry-meta { flex-direction: row; align-items: center; gap: 0.5rem; min-width: 0; width: 100%; }
  .entry-date { font-size: 0.8rem; }
  .entry-type { font-size: 0.6rem; }
  .entry-body { width: 100%; }
}
</style>
