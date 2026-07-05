import { Router } from 'express'
import { loadChronicle } from '../services/chronicleStore.js'
import { analyzeViolationsWithLm } from '../services/complaintGenerator.js'
import { logger } from '../services/logger.js'

const router = Router()

let cachedViolations = []

router.get('/violations', async (req, res, next) => {
  try {
    if (cachedViolations.length === 0) {
      const data = await loadChronicle()
      cachedViolations = await analyzeViolationsWithLm(data.entries)
    }
    res.json({ violations: cachedViolations })
  } catch (err) {
    next(err)
  }
})

router.post('/check', async (req, res, next) => {
  try {
    const data = await loadChronicle()
    cachedViolations = await analyzeViolationsWithLm(data.entries)

    if (req.body.entryId) {
      const filtered = cachedViolations.filter(v => v.relatedEntryId === req.body.entryId)
      return res.json({ violations: filtered })
    }

    res.json({ violations: cachedViolations })
  } catch (err) {
    next(err)
  }
})

router.post('/refresh', async (req, res, next) => {
  try {
    const data = await loadChronicle()
    cachedViolations = await analyzeViolationsWithLm(data.entries)
    logger.info(`Violations refreshed: ${cachedViolations.length} found`)
    res.json({ violations: cachedViolations, count: cachedViolations.length })
  } catch (err) {
    next(err)
  }
})

export default router
