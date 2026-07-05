<template>
  <div class="document-view">
    <h1>Добавить документ</h1>
    <p class="hint">Перетащите ZIP-архив ответа ФССП, PDF/TXT или вставьте текст вручную</p>

    <div v-if="processing" class="loading-overlay">
      <div class="spinner"></div>
      <p>Обработка: {{ processingFileName }}...</p>
      <p class="sub">Локальная модель анализирует документ</p>
    </div>

    <div class="drop-zone" :class="{ dragging, disabled: processing }" @drop.prevent="!processing && handleDrop($event)" @dragover.prevent="!processing && handleDragOver()" @click="!processing && chooseFile()">
      <p>📂 Перетащите ZIP / PDF / TXT сюда</p>
      <p class="sub">или нажмите для выбора файла</p>
    </div>
    <input ref="fileInput" type="file" accept=".zip,.txt,.pdf" multiple @change="handleFile" style="display:none" />

    <div v-if="recentlyAdded.length" class="recent-section">
      <h2>✅ Добавлено в хронику</h2>
      <div v-for="item in recentlyAdded" :key="item.name" class="recent-item">
        <span class="recent-name">{{ item.name }}</span>
        <span v-if="item.officer" class="recent-officer">{{ item.officer }}</span>
        <span v-else class="recent-officer dim">{{ item.from || '—' }}</span>
      </div>
      <div class="actions">
        <router-link to="/chronicle" class="btn btn-sm">📋 Перейти к хронологии</router-link>
      </div>
    </div>

    <div class="or-divider">— или —</div>

    <textarea v-model="manualText" placeholder="Вставьте текст документа вручную..." rows="8" class="text-input"></textarea>

    <div class="actions">
      <button v-if="manualText && !parsed" @click="parseText" class="btn">Распознать</button>
    </div>

    <div v-if="parsed" class="result">
      <h2>Распознанные данные</h2>

      <div class="fields">
        <div class="field"><label>Дата:</label><span>{{ parsed.date || '—' }}</span></div>
        <div class="field" v-if="parsed.doc_num"><label>Номер:</label><span>{{ parsed.doc_num }}</span></div>
        <div class="field"><label>От:</label><span>{{ parsed.from || '—' }}</span></div>
        <div class="field" v-if="parsed.officer">
          <label>Долж. лицо:</label>
          <span class="officer-name">{{ parsed.officer }}</span>
          <span v-if="parsed.officerPost" class="officer-post">{{ parsed.officerPost }}</span>
        </div>
        <div class="field" v-if="parsed.executor"><label>Исполнитель:</label><span>{{ parsed.executor }}</span></div>
        <div class="field"><label>Тема:</label><span>{{ parsed.topic || '—' }}</span></div>
        <div class="field"><label>Тип:</label><span class="type-badge" :class="parsed.type">{{ typeLabel(parsed.type) }}</span></div>
        <div class="field" v-if="parsed.queryKey"><label>Запрос №:</label><span>{{ parsed.queryKey }}</span></div>
      </div>

      <div class="actions">
        <button @click="confirmEntry" class="btn" :disabled="saving">
          {{ saving ? 'Сохранение...' : '✅ Подтвердить и добавить в хронику' }}
        </button>
        <button @click="parsed = null" class="btn btn-outline">Отмена</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useChronicleStore } from '../stores/chronicle.js'
import { useToast } from '../composables/useToast.js'
import { parseDocument } from '../api.js'

const chronicleStore = useChronicleStore()
const { toast } = useToast()
const fileInput = ref(null)
const manualText = ref('')
const parsed = ref(null)
const saving = ref(false)
const dragging = ref(false)
const recentlyAdded = ref([])
const processing = ref(false)
const processingFileName = ref('')

function typeLabel(type) {
  const labels = { response: 'Ответ ФССП', cover_letter: 'Сопроводительное', complaint: 'Жалоба', payment: 'Платёж', execution_action: 'Действие ИП', decision: 'Постановление' }
  return labels[type] || type
}

function chooseFile() {
  fileInput.value?.click()
}

function handleDragOver() {
  dragging.value = true
}

function handleFile(e) {
  dragging.value = false
  const files = e.target.files
  if (!files?.length) return
  processFiles(Array.from(files))
  e.target.value = ''
}

function handleDrop(e) {
  dragging.value = false
  const files = e.dataTransfer?.files
  if (!files?.length) return
  processFiles(Array.from(files))
}

const processedFiles = ref(new Set())

function isDuplicate(file) {
  const normalized = file.name.toLowerCase()
  if (processedFiles.value.has(normalized)) return true
  return recentlyAdded.value.some(item => item.name.toLowerCase() === normalized)
}

async function processFiles(files) {
  for (const file of files) {
    if (isDuplicate(file)) {
      toast(`⚠️ ${file.name} — уже добавлен`, 'warn')
      continue
    }

    if (file.name.endsWith('.zip')) {
      await uploadAndAddZip(file)
    } else {
      const text = await readFileAsText(file)
      manualText.value = text
      parsed.value = null
      await parseText()
    }
  }
}

function readFileAsText(file) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.readAsText(file)
  })
}

async function uploadAndAddZip(file) {
  processing.value = true
  processingFileName.value = file.name
  try {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/documents/upload', { method: 'POST', body: form })
    if (!res.ok) throw new Error('Upload failed')
    const data = await res.json()

    await chronicleStore.addEntry({
      date: data.date,
      type: data.type || 'response',
      direction: 'incoming',
      from: data.from || '',
      officer: data.officer || null,
      doc_num: data.doc_num || null,
      topic: data.topic || '',
      summary: data.summary || '',
      tags: data.tags || [],
      ref: [],
      doc_id: null,
      extended: {
        attachments: data.attachments,
        executor: data.executor,
        officerPost: data.officerPost,
        queryKey: data.queryKey,
        quotes: data.quotes || [],
        keySentences: data.keySentences || [],
        violations: data.violations || [],
        senderAgency: data.senderAgency || '',
      },
    })

    processedFiles.value.add(file.name.toLowerCase())
    recentlyAdded.value.unshift({
      name: file.name,
      officer: data.officer,
      from: data.from,
      date: data.date,
    })

    toast(`✅ ${file.name}: ${data.officer || data.from || 'добавлено'}`, 'success')
  } catch (err) {
    toast(`Ошибка: ${file.name}`, 'error')
  } finally {
    processing.value = false
    processingFileName.value = ''
  }
}

async function parseText() {
  const text = manualText.value
  if (!text.trim()) return
  try {
    const res = await parseDocument({ text })
    parsed.value = { ...res.data, isArchive: false }
    toast('Документ распознан', 'success')
  } catch {
    parsed.value = {
      date: '2026-07-03',
      type: 'response',
      from: 'Заводское РОСП г. Саратова',
      officer: null,
      doc_num: null,
      topic: 'Требуется уточнить',
      summary: text.slice(0, 200),
      isArchive: false,
    }
    toast('Не удалось распознать — заполнено вручную', 'warn')
  }
}

async function confirmEntry() {
  if (!parsed.value) return
  saving.value = true
  try {
    await chronicleStore.addEntry({
      date: parsed.value.date,
      type: parsed.value.type || 'response',
      direction: 'incoming',
      from: parsed.value.from || '',
      officer: parsed.value.officer || null,
      doc_num: parsed.value.doc_num || null,
      topic: parsed.value.topic || '',
      summary: parsed.value.summary || manualText.value?.slice(0, 300) || '',
      tags: parsed.value.tags || [],
      ref: [],
      doc_id: null,
      extended: {
        attachments: parsed.value.attachments,
        executor: parsed.value.executor,
        officerPost: parsed.value.officerPost,
        queryKey: parsed.value.queryKey,
        quotes: parsed.value.quotes || [],
        keySentences: parsed.value.keySentences || [],
        violations: parsed.value.violations || [],
        senderAgency: parsed.value.senderAgency || '',
      },
    })
    parsed.value = null
    manualText.value = ''
    toast('Запись добавлена в хронику', 'success')
  } catch {
    toast('Ошибка при сохранении', 'error')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.document-view { padding: 1rem; }
h1 { color: #cdd6f4; }
.hint { color: #a6adc8; font-size: 0.9rem; margin-bottom: 1rem; }
.drop-zone { border: 2px dashed #313244; border-radius: 12px; padding: 3rem 1rem; text-align: center; cursor: pointer; background: #181825; transition: border-color 0.2s, background 0.2s; }
.drop-zone:hover { border-color: #89b4fa; }
.drop-zone.dragging { border-color: #a6e3a1; background: #1e3a2f; }
.drop-zone p { margin: 0; color: #cdd6f4; font-size: 1.1rem; }
.drop-zone .sub { color: #6c7086; font-size: 0.85rem; margin-top: 0.3rem; }
.or-divider { text-align: center; color: #6c7086; margin: 1rem 0; }
.text-input { width: 100%; background: #1e1e2e; border: 1px solid #313244; color: #cdd6f4; border-radius: 8px; padding: 0.75rem; font-size: 0.9rem; font-family: inherit; resize: vertical; box-sizing: border-box; }
.actions { margin-top: 1rem; display: flex; gap: 0.75rem; flex-wrap: wrap; }
.btn { background: #89b4fa; color: #1e1e2e; padding: 0.6rem 1.2rem; border: none; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 0.9rem; }
.btn-sm { padding: 0.4rem 0.8rem; font-size: 0.8rem; text-decoration: none; }
.btn-outline { background: transparent; border: 1px solid #6c7086; color: #cdd6f4; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.recent-section { margin-top: 1rem; background: #1e3a2f; border: 1px solid #a6e3a1; border-radius: 8px; padding: 1rem; }
.recent-section h2 { color: #a6e3a1; font-size: 1rem; margin-bottom: 0.5rem; }
.recent-item { display: flex; gap: 0.5rem; padding: 0.3rem 0; font-size: 0.85rem; border-bottom: 1px solid #31324444; }
.recent-item:last-child { border: none; }
.recent-name { color: #a6adc8; min-width: 120px; font-family: monospace; font-size: 0.75rem; }
.recent-officer { color: #fab387; font-weight: 600; }
.recent-officer.dim { color: #a6adc8; font-weight: 400; }
.result { margin-top: 1.5rem; background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 1rem; }
.result h2 { color: #a6e3a1; margin-bottom: 0.75rem; }
.fields { display: grid; gap: 0.5rem; }
.field { display: flex; gap: 0.5rem; align-items: baseline; }
.field label { color: #a6adc8; min-width: 100px; font-weight: 600; flex-shrink: 0; }
.field span { color: #cdd6f4; }
.officer-name { color: #fab387; font-weight: 600; }
.officer-post { color: #6c7086; font-size: 0.8rem; margin-left: 0.3rem; }
.type-badge { display: inline-block; font-size: 0.75rem; padding: 0.15rem 0.5rem; border-radius: 4px; font-weight: 600; }
.type-badge.response { background: #a6e3a1; color: #1e1e2e; }
.type-badge.cover_letter { background: #89b4fa; color: #1e1e2e; }
.type-badge.decision { background: #cba6f7; color: #1e1e2e; }

.loading-overlay {
  background: #1e1e2e; border: 1px solid #89b4fa; border-radius: 12px;
  padding: 2rem; text-align: center; margin-bottom: 1rem;
  display: flex; flex-direction: column; align-items: center; gap: 0.5rem;
}
.loading-overlay p { color: #cdd6f4; margin: 0; }
.loading-overlay .sub { color: #6c7086; font-size: 0.8rem; }
.spinner {
  width: 32px; height: 32px; border: 3px solid #313244;
  border-top-color: #89b4fa; border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.drop-zone.disabled { opacity: 0.4; cursor: not-allowed; }

@media (max-width: 640px) {
  .document-view { padding: 0.5rem; }
  .drop-zone { padding: 1.5rem 0.75rem; }
  .fields { gap: 0.3rem; }
  .field { flex-direction: column; gap: 0.15rem; }
  .field label { min-width: auto; }
  .actions { flex-direction: column; }
  .btn { width: 100%; text-align: center; }
}
</style>
