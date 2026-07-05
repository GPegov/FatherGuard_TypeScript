<template>
  <div class="detail" v-if="entry">
    <button class="btn-back" @click="$router.back()">← Назад</button>

    <div class="card">
      <div class="header">
        <div class="header-row">
          <span class="date">{{ formatDate(entry.date) }}</span>
          <span class="direction-badge" :class="entry.direction">{{ entry.direction === 'incoming' ? 'Входящий' : 'Исходящий' }}</span>
          <span class="type-badge" :class="entry.type">{{ typeLabel(entry.type) }}</span>
        </div>
        <h2 class="topic">{{ entry.topic }}</h2>
      </div>

      <div class="fields">
        <div v-if="entry.from" class="field">
          <span class="label">Отправитель</span>
          <span class="value">{{ entry.from }}</span>
        </div>
        <div v-if="entry.officer" class="field">
          <span class="label">Должностное лицо</span>
          <span class="value">{{ entry.officer }}</span>
        </div>
        <div v-if="entry.officerPost" class="field">
          <span class="label">Должность</span>
          <span class="value">{{ entry.officerPost }}</span>
        </div>
        <div v-if="entry.executor" class="field">
          <span class="label">Исполнитель</span>
          <span class="value">{{ entry.executor }}</span>
        </div>
        <div v-if="entry.doc_num" class="field">
          <span class="label">Номер документа</span>
          <span class="value">{{ entry.doc_num }}</span>
        </div>
        <div v-if="entry.exec_prod" class="field">
          <span class="label">Исполнительное производство</span>
          <span class="value">{{ entry.exec_prod }}</span>
        </div>
        <div v-if="entry.amount != null" class="field">
          <span class="label">Сумма</span>
          <span class="value amount">{{ entry.amount.toLocaleString('ru-RU') }} руб.</span>
        </div>
        <div v-if="entry.queryKey" class="field">
          <span class="label">Ключ запроса</span>
          <span class="value mono">{{ entry.queryKey }}</span>
        </div>
      </div>

      <div v-if="entry.summary" class="section">
        <h3>Краткая суть</h3>
        <p class="summary-text">{{ entry.summary }}</p>
      </div>

      <div v-if="quotes.length" class="section">
        <h3>Ключевые предложения</h3>
        <ul class="quotes-list">
          <li v-for="(q, i) in quotes" :key="i">«{{ q }}»</li>
        </ul>
      </div>

      <div v-if="documentText && entry?.type === 'complaint'" class="section">
        <h3>Полный текст жалобы</h3>
        <pre class="full-text">{{ documentText }}</pre>
      </div>

      <div v-if="loadingDoc" class="section">
        <p class="loading-text">Загрузка текста...</p>
      </div>
      <div v-else-if="documentText && entry?.type !== 'complaint'" class="section">
        <h3>Полный текст документа</h3>
        <pre class="full-text">{{ documentText }}</pre>
      </div>

      <div v-if="violations.length" class="section">
        <h3>Нарушения</h3>
        <ul class="violations-list">
          <li v-for="(v, i) in violations" :key="i">{{ v }}</li>
        </ul>
      </div>

      <div v-if="entry.tags?.length" class="section tags-section">
        <span v-for="tag in entry.tags" :key="tag" class="tag">{{ tag }}</span>
      </div>

      <div v-if="entry.extended?.attachments?.length" class="section">
        <h3>Вложения</h3>
        <ul class="attachments-list">
          <li v-for="(att, i) in entry.extended.attachments" :key="i">{{ att.name || att }}</li>
        </ul>
      </div>

      <div class="meta-info">
        <span class="meta-id">ID: {{ entry.id }}</span>
        <span v-if="entry.doc_id" class="meta-id">Doc ID: {{ entry.doc_id }}</span>
      </div>
    </div>
  </div>
  <div v-else class="loading">Загрузка...</div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useChronicleStore } from '../stores/chronicle.js'
import { getDocFile } from '../api.js'

const route = useRoute()
const chronicleStore = useChronicleStore()
const entry = ref(null)
const documentText = ref('')
const loadingDoc = ref(false)

const quotes = computed(() => entry.value?.extended?.keySentences || entry.value?.extended?.quotes || [])
const violations = computed(() => entry.value?.extended?.violations || [])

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
  const found = chronicleStore.getEntryById(route.params.id)
  if (found) {
    entry.value = found
    // Load full text from file if doc_id is present
    if (found.doc_id) {
      loadingDoc.value = true
      try {
        const res = await getDocFile(found.doc_id)
        documentText.value = res.data.content
      } catch {
        documentText.value = ''
      } finally {
        loadingDoc.value = false
      }
    }
  }
})
</script>

<style scoped>
.detail { padding: 1rem; max-width: 800px; margin: 0 auto; }
.btn-back { background: none; border: 1px solid var(--border); color: var(--text2); padding: 0.4rem 0.8rem; border-radius: 6px; cursor: pointer; font-size: 0.85rem; margin-bottom: 1rem; }
.btn-back:hover { background: var(--surface); color: var(--text); }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem; }
.header { margin-bottom: 1.25rem; }
.header-row { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.5rem; }
.date { color: var(--blue); font-weight: 600; font-size: 1rem; }
.direction-badge { font-size: 0.65rem; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 600; text-transform: uppercase; }
.direction-badge.incoming { background: #1e3a5f; color: #89b4fa; }
.direction-badge.outgoing { background: #3a1e1e; color: #f38ba8; }
.type-badge { font-size: 0.65rem; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 600; text-transform: uppercase; }
.type-badge.complaint { background: #f38ba8; color: #1e1e2e; }
.type-badge.response { background: #a6e3a1; color: #1e1e2e; }
.type-badge.cover_letter { background: #89b4fa; color: #1e1e2e; }
.type-badge.payment { background: #f9e2af; color: #1e1e2e; }
.type-badge.execution_action { background: #fab387; color: #1e1e2e; }
.type-badge.decision { background: #cba6f7; color: #1e1e2e; }
.topic { color: var(--text); font-size: 1.1rem; font-weight: 600; margin: 0; }
.fields { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-bottom: 1.25rem; }
.field { display: flex; flex-direction: column; gap: 0.15rem; }
.label { font-size: 0.7rem; color: var(--text3); text-transform: uppercase; letter-spacing: 0.5px; }
.value { font-size: 0.9rem; color: var(--text); }
.value.amount { color: var(--yellow); font-weight: 600; }
.value.mono { font-family: var(--mono); font-size: 0.8rem; color: var(--text2); }
.section { margin-bottom: 1.25rem; }
.section h3 { font-size: 0.85rem; color: var(--text2); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 0.5rem; }
.summary-text { font-size: 0.9rem; color: var(--text); line-height: 1.6; white-space: pre-wrap; }
.quotes-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
.quotes-list li { font-size: 0.85rem; color: var(--text2); font-style: italic; padding: 0.5rem 0.75rem; background: var(--surface2); border-radius: 6px; border-left: 3px solid var(--blue); }
.violations-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
.violations-list li { font-size: 0.85rem; color: var(--red); padding: 0.5rem 0.75rem; background: var(--surface2); border-radius: 6px; border-left: 3px solid var(--red); }
.tags-section { display: flex; gap: 0.35rem; flex-wrap: wrap; }
.tag { font-size: 0.7rem; background: var(--surface2); color: var(--mauve); padding: 0.25rem 0.5rem; border-radius: 4px; border: 1px solid var(--border); }
.attachments-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }
.attachments-list li { font-size: 0.85rem; color: var(--blue); padding: 0.3rem 0.5rem; background: var(--surface2); border-radius: 4px; }
.full-text { white-space: pre-wrap; font-size: 0.85rem; color: var(--text); font-family: inherit; background: var(--surface2); padding: 1rem; border-radius: 6px; max-height: 60vh; overflow-y: auto; line-height: 1.6; border: 1px solid var(--border); }
.meta-info { display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid var(--border); }
.meta-id { font-size: 0.7rem; color: var(--text3); font-family: var(--mono); }
.loading { padding: 2rem; text-align: center; color: var(--text2); }
.loading-text { font-size: 0.85rem; color: var(--text3); font-style: italic; }

@media (max-width: 640px) {
  .detail { padding: 0.5rem; }
  .fields { grid-template-columns: 1fr; gap: 0.5rem; }
  .card { padding: 0.75rem; border-radius: 8px; }
}
</style>
