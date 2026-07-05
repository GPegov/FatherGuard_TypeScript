<template>
  <div class="settings-view">
    <h1>Настройки</h1>

    <section class="section">
      <h2>Данные заявителя</h2>
      <div class="field" v-if="chronicleStore.applicant">
        <div class="field-row"><label>ФИО</label><span>{{ chronicleStore.applicant.fullName }}</span></div>
        <div class="field-row"><label>Email</label><span>{{ chronicleStore.applicant.email }}</span></div>
        <div class="field-row"><label>СНИЛС</label><span>{{ chronicleStore.applicant.snils }}</span></div>
        <div class="field-row"><label>Дата рождения</label><span>{{ chronicleStore.applicant.birthDate }}</span></div>
        <div class="field-row"><label>Адрес</label><span>{{ chronicleStore.applicant.address }}</span></div>
      </div>
      <p v-else class="empty">Данные не загружены</p>
    </section>

    <section class="section">
      <h2>Подключение к почте (Mail.ru)</h2>
      <div class="email-creds">
        <div class="field-row">
          <label>Логин (email)</label>
          <input v-model="emailUser" class="input" placeholder="0280029@bk.ru" />
        </div>
        <div class="field-row">
          <label>Пароль</label>
          <input v-model="emailPass" type="password" class="input" placeholder="пароль приложения" />
        </div>
        <div class="field-actions">
          <span class="email-status" v-if="emailConfigured !== null">
            <span v-if="emailConfigured" class="status-ok">✓ настроено ({{ emailUser || '...' }})</span>
            <span v-else class="status-missing">✗ не настроено</span>
          </span>
          <button class="btn btn-save" @click="saveEmailCreds" :disabled="!emailUser || !emailPass">Сохранить</button>
          <button v-if="emailConfigured" class="btn btn-del" @click="deleteEmailCreds">Удалить</button>
          <button class="btn btn-dump" @click="dumpEmails" :disabled="!emailConfigured || dumping">{{ dumping ? 'Загрузка...' : 'Загрузить письма' }}</button>
        </div>
        <p v-if="dumpResult" class="email-msg ok">Скачано писем: {{ dumpResult }}</p>
        <p v-if="importResult" class="email-msg ok">Импортировано: {{ importResult.imported }} из {{ importResult.found }} госписем</p>
        <p v-if="emailMsg" class="email-msg" :class="{ ok: emailMsgOk, err: !emailMsgOk }">{{ emailMsg }}</p>
      </div>
    </section>

    <section class="section">
      <h2>Подключение к LM Studio</h2>
      <div class="field-row">
        <label>URL сервера</label>
        <input v-model="lmUrl" class="input" placeholder="http://localhost:1234" />
      </div>
    </section>

    <section class="section">
      <h2>Статистика</h2>
      <div v-if="chronicleStore.statistics.total != null" class="stats-grid">
        <div class="stat-item">Всего записей: <strong>{{ chronicleStore.statistics.total }}</strong></div>
        <div class="stat-item">Сумма: <strong>{{ (chronicleStore.statistics.totalAmounts || 0).toLocaleString('ru-RU') }} руб.</strong></div>
        <div class="stat-item">Должностных лиц: <strong>{{ chronicleStore.statistics.uniqueOfficers }}</strong></div>
        <div class="stat-item">ИП: <strong>{{ chronicleStore.statistics.uniqueExecProds }}</strong></div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useChronicleStore } from '../stores/chronicle.js'
import { getEmailCredentials, saveEmailCredentials, deleteEmailCredentials, dumpAllEmails, importGovernmentEmails } from '../api.js'

const chronicleStore = useChronicleStore()
const lmUrl = ref('http://localhost:1234')

const emailUser = ref('')
const emailPass = ref('')
const emailConfigured = ref(null)
const emailMsg = ref('')
const emailMsgOk = ref(false)
const dumpResult = ref(null)
const dumping = ref(false)
const importResult = ref(null)

async function loadEmailStatus() {
  try {
    const res = await getEmailCredentials()
    emailConfigured.value = res.data.configured
    emailUser.value = res.data.user || ''
  } catch { emailConfigured.value = false }
}

async function saveEmailCreds() {
  emailMsg.value = ''
  try {
    await saveEmailCredentials(emailUser.value, emailPass.value)
    emailConfigured.value = true
    emailPass.value = ''
    emailMsg.value = 'Сохранено'
    emailMsgOk.value = true
  } catch (e) {
    emailMsg.value = e.response?.data?.error || e.message
    emailMsgOk.value = false
  }
}

async function deleteEmailCreds() {
  emailMsg.value = ''
  try {
    await deleteEmailCredentials()
    emailConfigured.value = false
    emailUser.value = ''
    emailPass.value = ''
    emailMsg.value = 'Удалено'
    emailMsgOk.value = true
  } catch (e) {
    emailMsg.value = e.response?.data?.error || e.message
    emailMsgOk.value = false
  }
}

async function dumpEmails() {
  dumping.value = true
  dumpResult.value = null
  importResult.value = null
  emailMsg.value = ''
  try {
    // Step 1: full dump
    const dumpRes = await dumpAllEmails()
    dumpResult.value = dumpRes.data.count
    emailMsg.value = `Сохранены в email_dump/`
    emailMsgOk.value = true

    // Step 2: auto-import government emails
    const impRes = await importGovernmentEmails()
    importResult.value = { imported: impRes.data.imported, found: impRes.data.found }
    emailMsg.value += `, импортировано ${impRes.data.imported} из ${impRes.data.found} госписем`
  } catch (e) {
    emailMsg.value = e.response?.data?.error || e.message
    emailMsgOk.value = false
  } finally {
    dumping.value = false
  }
}

onMounted(() => {
  chronicleStore.loadAll()
  loadEmailStatus()
})
</script>

<style scoped>
.settings-view { padding: 1rem; max-width: 700px; }
h1 { color: #cdd6f4; }
.section { margin: 1.5rem 0; }
.section h2 { color: #89b4fa; font-size: 1.1rem; border-bottom: 1px solid #313244; padding-bottom: 0.3rem; margin-bottom: 0.75rem; }
.field { background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 1rem; }
.field-row { display: flex; gap: 1rem; padding: 0.3rem 0; }
.field-row label { color: #a6adc8; min-width: 120px; font-weight: 600; }
.field-row span { color: #cdd6f4; }
.input { width: 100%; background: #1e1e2e; border: 1px solid #313244; color: #cdd6f4; padding: 0.5rem; border-radius: 6px; box-sizing: border-box; }
.empty { color: #6c7086; font-style: italic; }
.stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
.stat-item { background: #1e1e2e; border: 1px solid #313244; border-radius: 6px; padding: 0.5rem 0.75rem; color: #cdd6f4; font-size: 0.9rem; }
.email-creds { background: #1e1e2e; border: 1px solid #313244; border-radius: 8px; padding: 1rem; }
.field-actions { display: flex; gap: 0.5rem; align-items: center; margin-top: 0.75rem; flex-wrap: wrap; }
.email-status { font-size: 0.85rem; }
.btn { padding: 0.4rem 0.9rem; border: none; border-radius: 6px; font-size: 0.8rem; font-weight: 600; cursor: pointer; color: #111; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-save { background: #a6e3a1; }
.btn-del { background: #f38ba8; }
.btn-test { background: #89b4fa; }
.btn-dump { background: #fab387; }
.email-msg { font-size: 0.85rem; margin-top: 0.5rem; }
.email-msg.ok { color: #a6e3a1; }
.email-msg.err { color: #f38ba8; }
.status-ok { color: #a6e3a1; }
.status-missing { color: #6c7086; }

@media (max-width: 640px) {
  .settings-view { padding: 0.5rem; }
  .field-row { flex-direction: column; gap: 0.2rem; }
  .field-row label { min-width: auto; }
  .stats-grid { grid-template-columns: 1fr; }
}
</style>
