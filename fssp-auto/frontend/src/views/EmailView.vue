<template>
  <div class="email-view">
    <h1>Почта — письма от госорганов</h1>

    <div class="toolbar">
      <button class="btn btn-primary" @click="refreshAll" :disabled="loading">
        {{ loading ? 'Обновление...' : 'Обновить базу писем' }}
      </button>
      <button class="btn btn-reprocess" @click="reprocess" :disabled="reprocessing">
        {{ reprocessing ? 'Обработка...' : 'Переобработать вложения' }}
      </button>
      <button class="btn btn-clean" @click="cleanup" :disabled="cleaning">
        {{ cleaning ? 'Удаление...' : 'Удалить нерелевантные' }}
      </button>
      <span v-if="lastScan" class="last-scan">Последнее обновление: {{ lastScan }}</span>
    </div>

    <div v-if="error" class="error-box">{{ error }}</div>
    <div v-if="success" class="success-box">{{ success }}</div>

    <div v-if="emails.length" class="email-list">
      <div class="email-header">
        <span class="col-agency">Ведомство</span>
        <span class="col-tier">Tier</span>
        <span class="col-date">Дата</span>
        <span class="col-from">Отправитель</span>
        <span class="col-subject">Тема</span>
        <span class="col-docnum">№ док</span>
        <span class="col-epp">ИП</span>
        <span class="col-status">Статус</span>
      </div>
      <div v-for="email in emails" :key="email.uid" class="email-row" :class="'tier-' + email.tier">
        <span class="col-agency">
          <span class="badge" :class="'agency-' + agencyClass(email.agency)">{{ email.agency }}</span>
        </span>
        <span class="col-tier">
          <span v-if="email.tier === 1" class="tier-badge tier-1">T1</span>
          <span v-else class="tier-badge tier-2">T2</span>
        </span>
        <span class="col-date">{{ email.date }}</span>
        <span class="col-from" :title="email.from">{{ shortFrom(email.from) }}</span>
        <span class="col-subject" :title="email.subject">{{ email.subject }}</span>
        <span class="col-docnum">{{ email.doc_num || '—' }}</span>
        <span class="col-epp">{{ email.exec_prod || '—' }}</span>
        <span class="col-status">
          <span v-if="email.alreadyImported" class="badge badge-imported">есть</span>
          <span v-else class="badge badge-new">новое</span>
        </span>
      </div>
    </div>

    <div v-if="lastImport" class="import-result">
      <h3>Результат последнего импорта</h3>
      <p>Найдено: {{ lastImport.found }}, Импортировано: {{ lastImport.imported }}</p>
      <div v-for="e in lastImport.newEntries" :key="e.id" class="import-item">
        <span class="date">{{ e.date }}</span>
        <span class="from">{{ e.from }}</span>
        <span class="topic">{{ e.topic }}</span>
      </div>
    </div>

    <div v-if="!loading && !emails.length && !error && !lastImport" class="empty">
      Нажмите «Обновить базу писем» для сканирования почты
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { fetchGovernmentEmails, importGovernmentEmails, cleanupEmailImports, reprocessAttachments } from '../api.js'

const loading = ref(false)
const reprocessing = ref(false)
const cleaning = ref(false)
const error = ref(null)
const success = ref(null)
const emails = ref([])
const lastImport = ref(null)
const lastScan = ref(null)

function shortFrom(f) {
  if (!f) return '—'
  const parts = f.split('<')
  return parts[0].trim() || parts[1]?.replace('>', '') || f
}

function agencyClass(a) {
  const map = {
    'ФССП России': 'fssp',
    'Прокуратура': 'prok',
    'Роспотребнадзор': 'rosp',
    'МинЮст России': 'minjust',
    'Суд': 'sud',
    'Госуслуги': 'gus',
    'Портал госуслуг Санкт-Петербурга': 'gus',
    'ФНС России': 'fns',
    'ЦБ РФ': 'cbr',
    'Роскомнадзор': 'rkn',
  }
  return map[a] || 'other'
}

async function refreshAll() {
  loading.value = true
  error.value = null
  success.value = null
  try {
    // Step 1: Импорт (сканирует только новые письма, начиная с lastScan)
    const imp = await importGovernmentEmails()
    lastImport.value = imp.data

    // Step 2: Обновить список — показать все госписьма
    const scan = await fetchGovernmentEmails()
    emails.value = scan.data.emails
    lastScan.value = scan.data.lastScan
    success.value = `Найдено ${scan.data.emails.length} писем от госорганов, импортировано ${imp.data.imported} новых`
  } catch (e) {
    error.value = e.response?.data?.detail || e.response?.data?.error || e.message
  } finally {
    loading.value = false
  }
}

async function reprocess() {
  reprocessing.value = true
  error.value = null
  success.value = null
  try {
    const res = await reprocessAttachments()
    success.value = res.data.message
  } catch (e) {
    error.value = e.response?.data?.error || e.message
  } finally {
    reprocessing.value = false
  }
}

async function cleanup() {
  cleaning.value = true
  error.value = null
  try {
    const res = await cleanupEmailImports()
    success.value = `Удалено ${res.data.removed} нерелевантных записей. Осталось: ${res.data.after}`
  } catch (e) {
    error.value = e.response?.data?.error || e.message
  } finally {
    cleaning.value = false
  }
}
</script>

<style scoped>
.email-view { padding: 1rem; }
h1 { color: #cdd6f4; margin-bottom: 1rem; font-size: 1.2rem; }
.toolbar { display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap; align-items: center; }
.btn { padding: 0.5rem 1rem; border: none; border-radius: 6px; font-size: 0.85rem; font-weight: 600; cursor: pointer; color: #111; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-primary { background: #89b4fa; }
.btn-success { background: #a6e3a1; }
.btn-clean { background: #f38ba8; color: #111; }
.btn-reprocess { background: #cba6f7; color: #111; }
.last-scan { color: #6c7086; font-size: 0.75rem; }
.error-box { background: #f38ba833; border: 1px solid #f38ba8; border-radius: 6px; padding: 0.6rem 1rem; color: #f38ba8; margin-bottom: 0.8rem; font-size: 0.85rem; }
.success-box { background: #a6e3a133; border: 1px solid #a6e3a1; border-radius: 6px; padding: 0.6rem 1rem; color: #a6e3a1; margin-bottom: 0.8rem; font-size: 0.85rem; }
.empty { color: #6c7086; text-align: center; padding: 3rem 1rem; }

.email-list { border: 1px solid #313244; border-radius: 8px; overflow: hidden; font-size: 0.75rem; }
.email-header, .email-row { display: grid; grid-template-columns: 100px 32px 80px 1.2fr 1.5fr 80px 80px 56px; align-items: center; gap: 4px; padding: 0.35rem 0.5rem; }
.email-header { background: #181825; color: #6c7086; font-weight: 600; border-bottom: 1px solid #313244; }
.email-row { cursor: default; border-bottom: 1px solid #181825; transition: background 0.1s; }
.email-row:last-child { border-bottom: none; }
.email-row:hover { background: #1e1e2e; }
.email-row.tier-1 { border-left: 3px solid #a6e3a1; }
.email-row.tier-2 { border-left: 3px solid #f9e2af; }

.col-date { color: #89b4fa; white-space: nowrap; }
.col-from { color: #cdd6f4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.col-subject { color: #a6adc8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.col-docnum, .col-epp { color: #94e2d5; font-size: 0.7rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.badge { display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 0.65rem; font-weight: 600; white-space: nowrap; }
.badge-imported { background: #89b4fa33; color: #89b4fa; }
.badge-new { background: #a6e3a133; color: #a6e3a1; }

.agency-fssp { background: #f38ba833; color: #f38ba8; }
.agency-prok { background: #cba6f733; color: #cba6f7; }
.agency-rosp { background: #fab38733; color: #fab387; }
.agency-minjust { background: #94e2d533; color: #94e2d5; }
.agency-sud { background: #89dceb33; color: #89dceb; }
.agency-gus { background: #74c7ec33; color: #74c7ec; }
.agency-fns { background: #a6e3a133; color: #a6e3a1; }
.agency-cbr { background: #f9e2af33; color: #f9e2af; }
.agency-rkn { background: #6c708633; color: #6c7086; }
.agency-other { background: #585b7033; color: #6c7086; }

.tier-badge { display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 0.65rem; font-weight: 700; }
.tier-1 { background: #a6e3a133; color: #a6e3a1; }
.tier-2 { background: #f9e2af33; color: #f9e2af; }

.import-result { margin-top: 1rem; background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 0.75rem; max-height: 400px; overflow-y: auto; }
.import-result h3 { color: #a6e3a1; font-size: 0.9rem; margin-bottom: 0.5rem; }
.import-result p { color: #6c7086; font-size: 0.8rem; }
.import-item { display: flex; gap: 0.5rem; padding: 0.2rem 0; font-size: 0.75rem; border-bottom: 1px solid #181825; }
.import-item .date { color: #89b4fa; white-space: nowrap; min-width: 80px; }
.import-item .from { color: #f38ba8; min-width: 120px; overflow: hidden; text-overflow: ellipsis; }
.import-item .topic { color: #a6adc8; overflow: hidden; text-overflow: ellipsis; }

@media (max-width: 768px) {
  .email-header, .email-row { grid-template-columns: 80px 28px 70px 1fr; }
  .col-docnum, .col-epp, .col-tier { display: none; }
}
</style>
