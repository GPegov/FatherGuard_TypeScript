import axios from 'axios'

let _showError = null
export function setErrorHandler(fn) {
  _showError = fn
}

const api = axios.create({
  baseURL: '/api',
  timeout: 20000,
})

const SILENT_PATHS = ['/complaints/lm-status', '/analysis/violations', '/analysis/check', '/analysis/refresh']

api.interceptors.response.use(
  (res) => res,
  (error) => {
    const url = error.config?.url || ''
    const silent = SILENT_PATHS.some(p => url.startsWith(p))

    if (!silent && _showError) {
      const msg = error.response?.data?.error
        || error.response?.data?.message
        || error.message
        || 'Неизвестная ошибка'
      _showError(msg, 'error')
    }

    return Promise.reject(error)
  },
)

export function getChronicle() {
  return api.get('/chronicle')
}

export function getEntries(params = {}) {
  return api.get('/chronicle/entries', { params })
}

export function getEntry(id) {
  return api.get(`/chronicle/entries/${id}`)
}

export function addEntry(entry) {
  return api.post('/chronicle/entries', entry)
}

export function updateEntry(id, data) {
  return api.put(`/chronicle/entries/${id}`, data)
}

export function deleteEntry(id) {
  return api.delete(`/chronicle/entries/${id}`)
}

export function getStatistics() {
  return api.get('/chronicle/statistics')
}

export function uploadDocument(file) {
  const form = new FormData()
  form.append('file', file)
  return api.post('/documents/upload', form)
}

export function parseDocument(text) {
  return api.post('/documents/parse', { text })
}

export function getViolations() {
  return api.get('/analysis/violations')
}

export function checkViolations(entryId) {
  return api.post('/analysis/check', { entryId })
}

export function generateComplaint(data) {
  return api.post('/complaints/generate', data)
}

export function getComplaints() {
  return api.get('/complaints')
}

export function getLmStatus() {
  return api.get('/complaints/lm-status')
}

export function listBackups() {
  return api.get('/backups')
}

export function createBackup(label) {
  return api.post('/backups/create', { label })
}

export function getBackupDetails(id) {
  return api.get(`/backups/${id}`)
}

export function restoreBackup(id) {
  return api.post(`/backups/${id}/restore`)
}

export function getGraphData() {
  return api.get('/chronicle/graph')
}

export function cleanupEmailImports() {
  return api.post('/chronicle/cleanup-email-imports', {}, { timeout: 120000 })
}

export function relinkResponses() {
  return api.post('/chronicle/relink', {}, { timeout: 60000 })
}

export function getDocFile(docId) {
  return api.get(`/documents/raw/${encodeURIComponent(docId)}`)
}

export function fetchEmails() {
  return api.get('/emails')
}

export function importEmails(emails) {
  return api.post('/emails/import', { emails })
}

export function dumpAllEmails() {
  return api.get('/emails/dump', { timeout: 600000 })
}

export function fetchGovernmentEmails() {
  return api.get('/emails/gov')
}

export function importGovernmentEmails() {
  return api.post('/emails/gov/import', {}, { timeout: 600000 })
}

export function reprocessAttachments() {
  return api.post('/emails/gov/reprocess-attachments', {}, { timeout: 600000 })
}

export function getEmailCredentials() {
  return api.get('/emails/credentials')
}

export function saveEmailCredentials(user, password) {
  return api.put('/emails/credentials', { user, password })
}

export function deleteEmailCredentials() {
  return api.delete('/emails/credentials')
}

export default api
