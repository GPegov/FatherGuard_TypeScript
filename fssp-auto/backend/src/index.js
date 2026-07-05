import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import compression from 'compression'

import chronicleRouter from './routes/chronicle.js'
import documentsRouter from './routes/documents.js'
import analysisRouter from './routes/analysis.js'
import complaintsRouter from './routes/complaints.js'
import backupsRouter from './routes/backups.js'
import emailsRouter from './routes/emails.js'
import { buildSystemPrompt } from './services/promptBuilder.js'
import { logger } from './services/logger.js'
import { config } from './config.js'
import { errorHandler, notFound } from './middleware/errorHandler.js'

const app = express()

app.use(helmet())
app.use(cors())
app.use(compression())
app.use(express.json({ limit: '10mb' }))

app.use((req, _res, next) => {
  if (req.path.startsWith('/api')) {
    logger.info(`${req.method} ${req.path}`, {
      query: Object.keys(req.query).length ? req.query : undefined,
      bodySize: req.body ? JSON.stringify(req.body).length : 0,
    })
  }
  next()
})

app.use('/api/chronicle', chronicleRouter)
app.use('/api/documents', documentsRouter)
app.use('/api/analysis', analysisRouter)
app.use('/api/complaints', complaintsRouter)
app.use('/api/backups', backupsRouter)
app.use('/api/emails', emailsRouter)

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() })
})

app.get('/api/status', (_req, res) => {
  res.json({ status: 'ok', version: '0.1.0', name: 'fssp-auto-backend', env: config.nodeEnv })
})

app.get('/api/system-prompt', async (req, res, next) => {
  try {
    const prompt = await buildSystemPrompt()
    res.json({ prompt, chars: prompt.length })
  } catch (err) {
    next(err)
  }
})

app.use(notFound)
app.use(errorHandler)

app.listen(config.port, () => {
  logger.info(`Server running on http://localhost:${config.port} (${config.nodeEnv})`)
})
