<template>
  <div class="backup-view">
    <div class="header">
      <h1>Резервные копии</h1>
      <button @click="createNew" class="btn" :disabled="creating">
        {{ creating ? 'Создание...' : '➕ Создать копию' }}
      </button>
    </div>

    <div v-if="loading" class="loading">
      <SkeletonLoader height="50px" v-for="i in 3" :key="i" style="margin-bottom:0.4rem" />
    </div>

    <div v-else-if="backups.length === 0" class="empty">
      Резервных копий пока нет
    </div>

    <div v-else class="backup-list">
      <div v-for="b in backups" :key="b.id" class="backup-card">
        <div class="backup-header">
          <span class="backup-date">{{ formatDate(b.createdAt) }}</span>
          <span class="backup-label">{{ b.label }}</span>
          <span class="backup-files">{{ b.files }} файлов</span>
        </div>
        <div class="backup-actions">
          <button @click="showDetails(b.id)" class="btn-small">👁 Файлы</button>
          <button @click="confirmRestore(b.id)" class="btn-small btn-danger">↩ Восстановить</button>
        </div>
        <div v-if="expanded === b.id" class="backup-details">
          <div v-if="detailsLoading">Загрузка...</div>
          <div v-else-if="details">
            <div v-for="f in details.files" :key="f.name" class="detail-row">
              <span class="file-name">{{ f.name }}</span>
              <span class="file-chars">{{ f.chars ? (f.chars / 1000).toFixed(1) + ' KB' : '—' }}</span>
              <span class="file-status" :class="f.status">{{ f.status }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <ConfirmModal
      :visible="showConfirm"
      title="Восстановление из бэкапа"
      message="Текущие файлы будут сохранены как отдельный бэкап, после чего файлы из выбранной копии будут восстановлены. Продолжить?"
      confirmText="Восстановить"
      :danger="true"
      @confirm="doRestore"
      @cancel="showConfirm = false"
    />
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { listBackups, createBackup, getBackupDetails, restoreBackup } from '../api.js'
import { useToast } from '../composables/useToast.js'
import SkeletonLoader from '../components/SkeletonLoader.vue'
import ConfirmModal from '../components/ConfirmModal.vue'

const { toast } = useToast()
const backups = ref([])
const loading = ref(true)
const creating = ref(false)
const expanded = ref(null)
const details = ref(null)
const detailsLoading = ref(false)
const showConfirm = ref(false)
const pendingRestoreId = ref(null)

function formatDate(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('ru-RU')
}

async function loadBackups() {
  loading.value = true
  try {
    const res = await listBackups()
    backups.value = res.data.backups || []
  } catch {
    toast('Не удалось загрузить список бэкапов', 'error')
  } finally {
    loading.value = false
  }
}

async function createNew() {
  creating.value = true
  try {
    const res = await createBackup('manual')
    toast(`Бэкап создан: ${res.data.timestamp}`, 'success')
    await loadBackups()
  } catch {
    toast('Ошибка при создании бэкапа', 'error')
  } finally {
    creating.value = false
  }
}

async function showDetails(id) {
  if (expanded.value === id) {
    expanded.value = null
    details.value = null
    return
  }
  expanded.value = id
  detailsLoading.value = true
  details.value = null
  try {
    const res = await getBackupDetails(id)
    details.value = res.data
  } catch {
    details.value = null
  } finally {
    detailsLoading.value = false
  }
}

function confirmRestore(id) {
  pendingRestoreId.value = id
  showConfirm.value = true
}

async function doRestore() {
  showConfirm.value = false
  const id = pendingRestoreId.value
  if (!id) return
  try {
    await restoreBackup(id)
    toast('Файлы восстановлены из бэкапа', 'success')
  } catch {
    toast('Ошибка при восстановлении', 'error')
  }
}

onMounted(loadBackups)
</script>

<style scoped>
.backup-view { padding: 1rem; }
.header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; }
h1 { color: #cdd6f4; }
.loading, .empty { color: #a6adc8; padding: 2rem; text-align: center; }
.backup-list { display: flex; flex-direction: column; gap: 0.5rem; }
.backup-card { background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 0.75rem; }
.backup-header { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; }
.backup-date { color: #89b4fa; font-weight: 600; }
.backup-label { color: #a6adc8; font-size: 0.85rem; background: #181825; padding: 0.15rem 0.5rem; border-radius: 4px; }
.backup-files { color: #6c7086; font-size: 0.8rem; margin-left: auto; }
.backup-actions { margin-top: 0.5rem; display: flex; gap: 0.5rem; }
.btn-small { background: #45475a; color: #cdd6f4; border: none; padding: 0.35rem 0.7rem; border-radius: 4px; cursor: pointer; font-size: 0.8rem; }
.btn-danger { background: #f38ba8; color: #1e1e2e; }
.backup-details { margin-top: 0.75rem; padding-top: 0.75rem; border-top: 1px solid #313244; }
.detail-row { display: flex; gap: 1rem; padding: 0.2rem 0; font-size: 0.85rem; }
.file-name { color: #cdd6f4; flex: 1; }
.file-chars { color: #6c7086; }
.file-status { font-size: 0.75rem; }
.file-status.ok { color: #a6e3a1; }
.btn { background: #89b4fa; color: #1e1e2e; padding: 0.6rem 1.2rem; border: none; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 0.9rem; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }

@media (max-width: 640px) {
  .backup-view { padding: 0.5rem; }
  .header { flex-direction: column; gap: 0.5rem; align-items: stretch; }
  .btn { text-align: center; }
  .backup-header { flex-direction: column; align-items: flex-start; gap: 0.25rem; }
  .backup-files { margin-left: 0; }
  .backup-actions { flex-wrap: wrap; }
  .detail-row { flex-wrap: wrap; gap: 0.4rem; }
}
</style>
