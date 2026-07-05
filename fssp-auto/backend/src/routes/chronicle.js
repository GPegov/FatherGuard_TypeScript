import { Router } from 'express'
import { loadChronicle, getEntryById, getFilteredEntries, getStatistics, saveChronicle } from '../services/chronicleStore.js'
import { AppError } from '../middleware/errorHandler.js'
import { validate, entrySchema } from '../services/validator.js'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.js'

const PROJECT_ROOT = config.paths.projectRoot

async function readDocText(docId) {
  if (!docId) return null
  const relativePath = docId.replace(/\//g, path.sep)
  const fullPath = path.resolve(PROJECT_ROOT, relativePath)
  try {
    const buf = await readFile(fullPath)
    // try UTF-8 strict first, fallback to Windows-1251
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf)
    } catch {
      return new TextDecoder('windows-1251').decode(buf)
    }
  } catch {
    return null
  }
}

function findComplaintByDate(text, complaintsByDate) {
  // "На № XXXXX от DD.MM.YYYY" or "На № XXXXX (XXXXX) от DD.MM.YYYY"
  const m = text.match(/На\s+№\s+\S+(?:\s*\(\S+\))?\s+от\s+(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return null
  const date = `${m[3]}-${m[2]}-${m[1]}`
  const exact = complaintsByDate[date]
  if (exact?.length) return exact[0]
  // ±1 day for date discrepancies
  const dt = new Date(date)
  if (isNaN(dt.getTime())) return null
  for (const offset of [-1, 1]) {
    const adj = new Date(dt)
    adj.setDate(adj.getDate() + offset)
    const adjStr = adj.toISOString().slice(0, 10)
    const c = complaintsByDate[adjStr]
    if (c?.length) return c[0]
  }
  return null
}

function findComplaintByRegistrationDate(text, complaintsByDate) {
  // "зарегистрированное в прокуратуре области DD.MM.YYYY"
  // "зарегистрированное в ФССП России DD.MM.YYYY"
  const m = text.match(/зарегистрированное\s+(?:в\s+\S+\s+)?(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return null
  const date = `${m[3]}-${m[2]}-${m[1]}`
  const exact = complaintsByDate[date]
  if (exact?.length) return exact[0]
  const dt = new Date(date)
  if (isNaN(dt.getTime())) return null
  for (let offset = -7; offset <= 7; offset++) {
    if (offset === 0) continue
    const adj = new Date(dt)
    adj.setDate(adj.getDate() + offset)
    const adjStr = adj.toISOString().slice(0, 10)
    const c = complaintsByDate[adjStr]
    if (c?.length) return c[0]
  }
  return null
}

const router = Router()

router.get('/', async (_req, res, next) => {
  try {
    const data = await loadChronicle()
    res.json(data)
  } catch (err) {
    next(err)
  }
})

router.get('/entries', async (req, res, next) => {
  try {
    await loadChronicle()
    const { type, direction, from, officer, tag, year } = req.query
    const entries = getFilteredEntries({ type, direction, from, officer, tag, year })
    res.json(entries)
  } catch (err) {
    next(err)
  }
})

router.get('/entries/:id', async (req, res, next) => {
  try {
    await loadChronicle()
    const entry = getEntryById(req.params.id)
    if (!entry) throw new AppError('Entry not found', 404)
    res.json(entry)
  } catch (err) {
    next(err)
  }
})

router.post('/entries', validate(entrySchema), async (req, res, next) => {
  try {
    const data = await loadChronicle()
    const body = req.body
    const newEntry = {
      id: body.id || `${body.date}_entry_${Date.now()}`,
      date: body.date,
      type: body.type,
      direction: body.direction || 'incoming',
      from: body.from || '',
      officer: body.officer || null,
      doc_num: body.doc_num || null,
      ref: body.ref || [],
      topic: body.topic || '',
      exec_prod: body.exec_prod || null,
      amount: body.amount ?? null,
      summary: body.summary || '',
      tags: body.tags || [],
      doc_id: body.doc_id || null,
      extended: body.extended || {},
    }

    data.entries.push(newEntry)
    data.meta.totalEntries = data.entries.length
    data.meta.lastUpdated = new Date().toISOString()

    await saveChronicle(data)
    res.status(201).json(newEntry)
  } catch (err) {
    next(err)
  }
})

router.delete('/entries/:id', async (req, res, next) => {
  try {
    const data = await loadChronicle()
    const idx = data.entries.findIndex(e => e.id === req.params.id)
    if (idx === -1) throw new AppError('Entry not found', 404)

    data.entries.splice(idx, 1)
    data.meta.totalEntries = data.entries.length
    data.meta.lastUpdated = new Date().toISOString()

    await saveChronicle(data)
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

router.put('/entries/:id', async (req, res, next) => {
  try {
    const data = await loadChronicle()
    const idx = data.entries.findIndex(e => e.id === req.params.id)
    if (idx === -1) throw new AppError('Entry not found', 404)

    data.entries[idx] = { ...data.entries[idx], ...req.body, id: req.params.id }
    data.meta.lastUpdated = new Date().toISOString()

    await saveChronicle(data)
    res.json(data.entries[idx])
  } catch (err) {
    next(err)
  }
})

router.get('/graph', async (_req, res, next) => {
  try {
    const data = await loadChronicle()
    const entries = data.entries

    // Index complaints by date for response_to_complaint matching
    const complaints = entries.filter(e => e.type === 'complaint' && e.direction === 'outgoing')
    const complaintsByDate = {}
    for (const c of complaints) {
      const d = c.date
      if (!complaintsByDate[d]) complaintsByDate[d] = []
      complaintsByDate[d].push(c)
    }

    // Collect all complaint→response edges from extended.events + document text
    const edges = []
    const edgeSet = new Set() // dedup by "source:target"

    // 1) Parse extended.events for response_to_complaint
    for (const entry of entries) {
      if (!entry.extended?.events) continue
      for (const evt of entry.extended.events) {
        if (evt.type !== 'response_to_complaint') continue
        let complaintId = evt.complaintId
        if (!complaintId) {
          const m = evt.desc?.match(/от\s+(\d{2})\.(\d{2})\.(\d{4})/)
          if (!m) continue
          const complaintDate = `${m[3]}-${m[2]}-${m[1]}`
          const candidates = complaintsByDate[complaintDate]
          if (candidates?.length) complaintId = candidates[0].id
        }
        if (!complaintId) continue
        const key = `${complaintId}:${entry.id}`
        if (!edgeSet.has(key)) {
          edgeSet.add(key)
          edges.push({ source: complaintId, target: entry.id })
        }
      }
    }

    // 2) Scan document text for reference patterns
    for (const entry of entries) {
      const text = await readDocText(entry.doc_id)
      if (!text) continue

      let complaint = findComplaintByDate(text, complaintsByDate)
      if (!complaint) complaint = findComplaintByRegistrationDate(text, complaintsByDate)
      if (!complaint) continue

      const key = `${complaint.id}:${entry.id}`
      if (edgeSet.has(key)) continue
      edgeSet.add(key)
      edges.push({ source: complaint.id, target: entry.id })
    }

    // Build complaint → [responseIds] map for node flags
    const complaintResponseIds = {}
    for (const e of edges) {
      if (!complaintResponseIds[e.source]) complaintResponseIds[e.source] = []
      complaintResponseIds[e.source].push(e.target)
    }

    const nodes = entries.map(e => {
      const n = {
        id: e.id,
        type: e.type,
        direction: e.direction,
        date: e.date,
        topic: e.topic,
        from: e.from,
        officer: e.officer,
      }
      if (e.type === 'complaint') {
        n.hasResponse = !!complaintResponseIds[e.id]
        n.linkedResponseId = (complaintResponseIds[e.id] || [])[0] || null
      }
      return n
    })

    const typeOrder = ['complaint', 'response', 'cover_letter', 'payment', 'decision', 'execution_action']
    const monthMap = {}
    for (const entry of entries) {
      const period = entry.date?.slice(0, 7)
      if (!period) continue
      if (!monthMap[period]) {
        monthMap[period] = { period }
        for (const t of typeOrder) monthMap[period][t] = 0
        monthMap[period].total = 0
      }
      monthMap[period][entry.type] = (monthMap[period][entry.type] || 0) + 1
      monthMap[period].total++
    }
    const activity = Object.values(monthMap).sort((a, b) => a.period.localeCompare(b.period))

    const dates = entries.map(e => e.date).filter(Boolean).sort()
    const range = { earliest: dates[0], latest: dates[dates.length - 1] }

    res.json({ nodes, edges, activity, range })
  } catch (err) {
    next(err)
  }
})

router.post('/cleanup-email-imports', async (_req, res, next) => {
  try {
    const { ALWAYS_RELEVANT_AGENCIES } = await import('../services/emailService.js')
    const data = await loadChronicle()

    const before = data.entries.length
    const removed = []

    for (let i = data.entries.length - 1; i >= 0; i--) {
      const e = data.entries[i]
      if (!e.tags?.includes('email_import')) continue
      if (ALWAYS_RELEVANT_AGENCIES.includes(e.from)) continue
      removed.push({ id: e.id, from: e.from, topic: e.topic?.slice(0, 60) })
      data.entries.splice(i, 1)
    }

    data.meta.totalEntries = data.entries.length
    data.meta.lastUpdated = new Date().toISOString()
    await saveChronicle(data)

    res.json({ before, after: data.entries.length, removed: removed.length, details: removed.slice(0, 500) })
  } catch (err) {
    next(err)
  }
})

router.get('/statistics', async (_req, res, next) => {
  try {
    await loadChronicle()
    res.json(getStatistics())
  } catch (err) {
    next(err)
  }
})

router.post('/relink', async (_req, res, next) => {
  try {
    const { linkResponsesToComplaints } = await import('../services/emailService.js')
    const data = await loadChronicle()
    const result = await linkResponsesToComplaints(data)
    data.meta.lastUpdated = new Date().toISOString()
    await saveChronicle(data)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

export default router
