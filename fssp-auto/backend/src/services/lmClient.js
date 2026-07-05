import { config } from '../config.js'
import { logger } from './logger.js'

const LM_URL = config.lm.url
const LM_TIMEOUT = 120000

export async function queryLmStudio({ messages, temperature = 0.3, maxTokens = 4096 }) {
  const url = `${LM_URL}/v1/chat/completions`
  const start = Date.now()

  const body = {
    model: config.lm.model,
    messages,
    temperature,
    max_tokens: maxTokens,
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(LM_TIMEOUT),
  })

  const elapsed = Date.now() - start

  if (!response.ok) {
    const errText = await response.text()
    logger.error(`LM Studio error (${response.status}) after ${elapsed}ms`, { error: errText })
    throw new Error(`LM Studio недоступен (${response.status}): ${errText}`)
  }

  const data = await response.json()
  const content = data.choices?.[0]?.message?.content || ''

  logger.info(`LM query OK: ${elapsed}ms, ${Math.ceil(content.length / 1000)}KB`)
  return content
}

export async function checkLmStatus() {
  try {
    const response = await fetch(`${LM_URL}/v1/models`, {
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) return { status: 'error', message: `HTTP ${response.status}` }
    const data = await response.json()
    return { status: 'ok', models: data.data?.map(m => m.id) || [] }
  } catch (err) {
    return { status: 'offline', message: 'LM Studio не запущен или недоступен' }
  }
}
