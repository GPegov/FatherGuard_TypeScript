import { Router } from 'express'
import { generateComplaint } from '../services/complaintGenerator.js'
import { checkLmStatus } from '../services/lmClient.js'
import { validate, complaintGenerateSchema } from '../services/validator.js'

const router = Router()

const history = []

router.post('/generate', validate(complaintGenerateSchema), async (req, res, next) => {
  try {
    const { target, violations, context, entryIds } = req.body
    const result = await generateComplaint({ target, violations, context, entryIds })

    history.push({
      id: `complaint_${Date.now()}`,
      ...result,
    })

    res.json(result)
  } catch (err) {
    const msg = err.message || ''
    const isLmOffline = msg.includes('LM Studio') || msg.includes('aborted') || msg.includes('timedout')

    if (isLmOffline) {
      return res.json({
        text: null,
        target: req.body.target,
        violations: req.body.violations || [],
        generatedAt: new Date().toISOString(),
        error: 'LM Studio недоступен. Запустите LM Studio и повторите попытку.',
      })
    }

    next(err)
  }
})

router.get('/', (_req, res) => {
  res.json({ complaints: history })
})

router.get('/lm-status', async (_req, res) => {
  const status = await checkLmStatus()
  res.json(status)
})

export default router
