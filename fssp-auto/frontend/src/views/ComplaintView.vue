<template>
  <div class="complaint-view">
    <h1>Генерация жалобы</h1>

    <div class="lm-status" :class="lmStatus">
      LM Studio: {{ lmStatusText }}
    </div>

    <div class="form">
      <div class="form-group">
        <label>Куда направляется жалоба</label>
        <select v-model="target" class="input">
          <option value="ГУФССП России по Саратовской области">ГУФССП России по Саратовской области</option>
          <option value="Прокуратура Саратовской области">Прокуратура Саратовской области</option>
          <option value="Прокуратура Заводского района г. Саратова">Прокуратура Заводского района г. Саратова</option>
          <option value="ФССП России (Москва)">ФССП России (Москва)</option>
        </select>
      </div>

      <div class="form-group">
        <label>Выберите нарушения для жалобы</label>
        <div v-if="violationsStore.violations.length === 0" class="empty-hint">
          Нарушения не загружены.
          <button @click="loadViolations" class="link-btn">Загрузить нарушения</button>
        </div>
        <div v-for="(v, i) in violationsStore.violations" :key="i" class="checkbox-row">
          <input type="checkbox" :value="i" v-model="selectedViolations" :id="'v-'+i" />
          <label :for="'v-'+i">
            <span class="sev" :class="v.severity || 'medium'">{{ v.severity || 'medium' }}</span>
            {{ v.desc }} (<strong>{{ v.law }}</strong>)
          </label>
        </div>
      </div>

      <div class="form-group">
        <label>Дополнительный контекст</label>
        <textarea v-model="userContext" class="input textarea" rows="4" placeholder="Опишите важные детали, которые не учтены..."></textarea>
      </div>

      <div class="actions">
        <button @click="loadViolations" class="btn btn-secondary" :disabled="loadingViolations">
          {{ loadingViolations ? 'Загрузка...' : 'Обновить нарушения' }}
        </button>
        <button @click="generate" class="btn" :disabled="generating || selectedViolations.length === 0">
          {{ generating ? 'Генерация...' : '🤖 Сгенерировать жалобу' }}
        </button>
      </div>
    </div>

    <div v-if="error" class="error-msg">{{ error }}</div>

    <div v-if="complaintsStore.currentResult" class="result">
      <h2>Сгенерированная жалоба</h2>
      <div class="complaint-meta">
        Адресат: <strong>{{ complaintsStore.currentResult.target }}</strong>
      </div>
      <pre class="complaint-text">{{ complaintsStore.currentResult.text }}</pre>
      <div class="actions">
        <button @click="copyText" class="btn btn-secondary">📋 Копировать</button>
        <button @click="saveComplaint" class="btn">💾 Сохранить</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useComplaintsStore } from '../stores/complaints.js'
import { useViolationsStore } from '../stores/violations.js'
import { useChronicleStore } from '../stores/chronicle.js'
import { getLmStatus } from '../api.js'
import { useToast } from '../composables/useToast.js'

const complaintsStore = useComplaintsStore()
const violationsStore = useViolationsStore()
const chronicleStore = useChronicleStore()
const { toast } = useToast()

const target = ref('ГУФССП России по Саратовской области')
const selectedViolations = ref([])
const userContext = ref('')
const generating = ref(false)
const loadingViolations = ref(false)
const error = ref('')
const lmStatus = ref('checking')

const lmStatusText = computed(() => {
  if (lmStatus.value === 'ok') return 'Подключена'
  if (lmStatus.value === 'checking') return 'Проверка...'
  return 'Недоступна'
})

async function checkLm() {
  try {
    const res = await getLmStatus()
    lmStatus.value = res.data.status || 'offline'
  } catch {
    lmStatus.value = 'offline'
  }
}

async function loadViolations() {
  loadingViolations.value = true
  await violationsStore.loadAll()
  loadingViolations.value = false
}

async function generate() {
  error.value = ''
  generating.value = true
  const selected = selectedViolations.value.map(i => violationsStore.violations[i]).filter(Boolean)
  try {
    await complaintsStore.generate({
      target: target.value,
      violations: selected,
      context: userContext.value || undefined,
    })
    const result = complaintsStore.currentResult
    if (result?.text) {
      await chronicleStore.addEntry({
        date: new Date().toISOString().slice(0, 10),
        type: 'complaint',
        direction: 'outgoing',
        from: 'Пегов Г.В.',
        topic: `Жалоба в ${result.target}`,
        summary: result.text.slice(0, 500),
        tags: ['жалоба', ...selected.map(v => v.law?.toLowerCase().replace(/[^а-яё0-9_]/g, '_').slice(0, 30)).filter(Boolean)],
        ref: [],
        doc_id: null,
        extended: {
          complaintText: result.text,
          violations: selected.map(v => `${v.desc} (${v.law})`),
          target: result.target,
        },
      })
      toast('✅ Жалоба сохранена в хронику', 'success')
    }
  } catch (e) {
    error.value = 'Ошибка генерации: ' + (e.response?.data?.message || e.message)
  } finally {
    generating.value = false
  }
}

function copyText() {
  const text = complaintsStore.currentResult?.text
  if (text) navigator.clipboard.writeText(text)
}

function saveComplaint() {
  const text = complaintsStore.currentResult?.text
  if (!text) return
  const blob = new Blob([text], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `Жалоба_${new Date().toISOString().slice(0, 10)}.txt`
  a.click()
  URL.revokeObjectURL(url)
}

onMounted(() => {
  checkLm()
  loadViolations()
})
</script>

<style scoped>
.complaint-view { padding: 1rem; max-width: 800px; }
h1 { color: #cdd6f4; }
.lm-status { padding: 0.4rem 0.8rem; border-radius: 6px; font-size: 0.8rem; font-weight: 600; margin-bottom: 1rem; display: inline-block; }
.lm-status.ok { background: #1e3a2f; color: #a6e3a1; border: 1px solid #a6e3a1; }
.lm-status.offline { background: #3a1e1e; color: #f38ba8; border: 1px solid #f38ba8; }
.lm-status.checking { background: #1e1e2e; color: #f9e2af; border: 1px solid #f9e2af; }
.form { margin-top: 1rem; }
.form-group { margin-bottom: 1rem; }
.form-group label { display: block; color: #a6adc8; font-size: 0.85rem; margin-bottom: 0.4rem; font-weight: 600; }
.input { width: 100%; background: #1e1e2e; border: 1px solid #313244; color: #cdd6f4; padding: 0.6rem; border-radius: 6px; font-size: 0.9rem; box-sizing: border-box; }
.textarea { resize: vertical; font-family: inherit; }
.checkbox-row { display: flex; gap: 0.5rem; align-items: flex-start; padding: 0.3rem 0; }
.checkbox-row input { margin-top: 0.3rem; }
.checkbox-row label { color: #cdd6f4; font-size: 0.85rem; flex: 1; }
.sev { font-size: 0.6rem; text-transform: uppercase; padding: 0.15rem 0.4rem; border-radius: 3px; font-weight: 700; display: inline-block; margin-right: 0.3rem; }
.sev.high { background: #f38ba8; color: #1e1e2e; }
.sev.medium { background: #f9e2af; color: #1e1e2e; }
.sev.low { background: #a6e3a1; color: #1e1e2e; }
.empty-hint { color: #6c7086; font-size: 0.85rem; }
.link-btn { background: none; border: none; color: #89b4fa; cursor: pointer; text-decoration: underline; font-size: 0.85rem; }
.actions { display: flex; gap: 0.75rem; margin-top: 1rem; flex-wrap: wrap; }
.btn { background: #89b4fa; color: #1e1e2e; padding: 0.6rem 1.2rem; border: none; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 0.9rem; transition: opacity 0.2s; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.btn-secondary { background: #45475a; color: #cdd6f4; }
.btn-secondary:hover { background: #585b70; }
.error-msg { margin-top: 1rem; padding: 0.75rem; background: #3a1e1e; border: 1px solid #f38ba8; border-radius: 6px; color: #f38ba8; }
.result { margin-top: 1.5rem; background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 1rem; }
.result h2 { color: #a6e3a1; }
.complaint-meta { color: #a6adc8; font-size: 0.85rem; margin-bottom: 0.75rem; }
.complaint-text { white-space: pre-wrap; font-size: 0.85rem; color: #cdd6f4; font-family: inherit; background: #11111b; padding: 1rem; border-radius: 6px; max-height: 500px; overflow-y: auto; line-height: 1.6; }

@media (max-width: 640px) {
  .complaint-view { padding: 0.5rem; }
  .actions { flex-direction: column; }
  .btn { width: 100%; text-align: center; }
  .checkbox-row { align-items: flex-start; }
  .complaint-text { font-size: 0.8rem; padding: 0.75rem; max-height: 60vh; }
}
</style>
