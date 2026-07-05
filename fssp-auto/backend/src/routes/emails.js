import { Router } from 'express'
import { getEmails, getStoredCredentials, setStoredCredentials, clearStoredCredentials, dumpAllEmails, getGovernmentEmails, importGovernmentEmails, reprocessAttachments } from '../services/emailService.js'
import { loadChronicle, saveChronicle } from '../services/chronicleStore.js'
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.js'

const router = Router()

router.get('/credentials', async (_req, res) => {
  const creds = await getStoredCredentials()
  res.json({ configured: !!creds, user: creds?.user || null })
})

router.put('/credentials', async (req, res, next) => {
  try {
    const { user, password } = req.body
    if (!user || !password) return res.status(400).json({ error: 'user and password required' })
    await setStoredCredentials(user, password)
    res.json({ configured: true, user })
  } catch (err) { next(err) }
})

router.delete('/credentials', async (_req, res, next) => {
  try {
    await clearStoredCredentials()
    res.json({ configured: false })
  } catch (err) { next(err) }
})

router.get('/dump', async (_req, res, next) => {
  try {
    const creds = await getStoredCredentials()
    if (!creds) return res.status(400).json({ error: 'Email not configured' })
    const result = await dumpAllEmails(creds.user, creds.password)
    res.json(result)
  } catch (err) {
    if (err.code === 'AUTHENTICATIONFAILED') {
      return res.status(401).json({ error: 'Authentication failed' })
    }
    next(err)
  }
})

router.get('/gov', async (_req, res, next) => {
  try {
    const creds = await getStoredCredentials()
    if (!creds) return res.status(400).json({ error: 'Email not configured' })
    const data = await loadChronicle()
    const lastScan = data.meta?.lastEmailScan || null
    const emails = await getGovernmentEmails(creds.user, creds.password)
    res.json({ count: emails.length, emails, lastScan })
  } catch (err) {
    if (err.code === 'AUTHENTICATIONFAILED') return res.status(401).json({ error: 'Authentication failed' })
    next(err)
  }
})

router.post('/gov/import', async (_req, res, next) => {
  try {
    const creds = await getStoredCredentials()
    if (!creds) return res.status(400).json({ error: 'Email not configured' })
    const result = await importGovernmentEmails(creds.user, creds.password)
    res.json(result)
  } catch (err) {
    if (err.code === 'AUTHENTICATIONFAILED') return res.status(401).json({ error: 'Authentication failed' })
    next(err)
  }
})

router.post('/gov/reprocess-attachments', async (_req, res, next) => {
  try {
    const creds = await getStoredCredentials()
    if (!creds) return res.status(400).json({ error: 'Email not configured' })
    const result = await reprocessAttachments(creds.user, creds.password)
    res.json(result)
  } catch (err) {
    if (err.code === 'AUTHENTICATIONFAILED') return res.status(401).json({ error: 'Authentication failed' })
    next(err)
  }
})

router.get('/', async (_req, res, next) => {
  try {
    const creds = await getStoredCredentials()
    if (!creds) return res.status(400).json({ error: 'Email not configured' })
    const emails = await getEmails(creds.user, creds.password)
    res.json({ count: emails.length, emails })
  } catch (err) {
    if (err.code === 'AUTHENTICATIONFAILED') {
      return res.status(401).json({ error: 'Authentication failed' })
    }
    next(err)
  }
})

router.post('/import', async (req, res, next) => {
  try {
    const { emails: selected } = req.body
    if (!selected?.length) return res.status(400).json({ error: 'No emails selected' })

    const data = await loadChronicle()
    const created = []

    for (const email of selected) {
      const id = `${email.date}_email_import_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

      const text = email.text || ''

      const docId = `email_import/${id}.txt`
      const docDir = path.resolve(config.paths.projectRoot, 'email_import')
      const docPath = path.resolve(docDir, `${id}.txt`)

      await mkdir(docDir, { recursive: true })
      const header = `From: ${email.from}\nDate: ${email.date}\nSubject: ${email.subject || ''}\n\n`
      await writeFile(docPath, header + text, 'utf-8')

      const entry = {
        id,
        date: email.date,
        type: 'response',
        direction: 'incoming',
        from: email.from || 'Неизвестно',
        officer: null,
        doc_num: null,
        ref: [],
        topic: email.subject?.slice(0, 200) || 'Импортировано из почты',
        exec_prod: null,
        amount: null,
        summary: text.slice(0, 1000),
        tags: ['email_import'],
        doc_id: docId,
        extended: {},
      }

      data.entries.push(entry)
      created.push(entry)
    }

    data.meta.totalEntries = data.entries.length
    data.meta.lastUpdated = new Date().toISOString()
    await saveChronicle(data)

    res.json({ imported: created.length, entries: created })
  } catch (err) {
    next(err)
  }
})

export default router
