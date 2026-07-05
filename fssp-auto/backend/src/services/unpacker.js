import AdmZip from 'adm-zip'
import path from 'node:path'
import os from 'node:os'
import { writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { config } from '../config.js'
import { logger } from './logger.js'
import { queryLmStudio } from './lmClient.js'

const FSSP_NS = 'http://www.fssprus.ru/namespace/IRequestOther/2021/1'

function parseXmlField(xml, tag) {
  const match = xml.match(new RegExp(`<fssp:${tag}(?:\\s[^>]*)?>([^<]*)</fssp:${tag}>`))
  return match ? match[1].trim() : null
}

export function parseMetadata(xmlText) {
  const docType = parseXmlField(xmlText, 'DocType')
  const docDate = parseXmlField(xmlText, 'DocDate')
  const docName = parseXmlField(xmlText, 'DocName')
  const author = parseXmlField(xmlText, 'AuthorName')
  const authorShort = parseXmlField(xmlText, 'AuthorShortName')
  const signerName = parseXmlField(xmlText, 'AuthorSignerName')
  const signerPost = parseXmlField(xmlText, 'AuthorSignerPost')
  const executorName = parseXmlField(xmlText, 'AuthorExecutorName')
  const executorPhone = parseXmlField(xmlText, 'AuthorExecutorPhone')
  const queryKey = parseXmlField(xmlText, 'QueryKey')
  const queryNumber = parseXmlField(xmlText, 'QueryNumber')
  const queryDate = parseXmlField(xmlText, 'QueryDate')
  const externalKey = parseXmlField(xmlText, 'ExternalKey')
  const barcode = parseXmlField(xmlText, 'Barcode')

  const attachments = []
  const attachRegex = /<fssp:Attachment>([\s\S]*?)<\/fssp:Attachment>/g
  let m
  while ((m = attachRegex.exec(xmlText)) !== null) {
    const nameMatch = m[1].match(/<fssp:DsFileName>([^<]*)<\/fssp:DsFileName>/)
    const digestMatch = m[1].match(/<fssp:DsDataDigest>([^<]*)<\/fssp:DsDataDigest>/)
    if (nameMatch) {
      attachments.push({
        name: nameMatch[1].trim(),
        digest: digestMatch ? digestMatch[1].trim() : null,
      })
    }
  }

  const recipients = []
  const recvRegex = /<fssp:Sendlist>([\s\S]*?)<\/fssp:Sendlist>/g
  while ((m = recvRegex.exec(xmlText)) !== null) {
    const nameMatch = m[1].match(/<fssp:Receiver>([^<]*)<\/fssp:Receiver>/)
    const addrMatch = m[1].match(/<fssp:ReceiverAddr>([^<]*)<\/fssp:ReceiverAddr>/)
    const typeMatch = m[1].match(/<fssp:ReceiverAddrType>([^<]*)<\/fssp:ReceiverAddrType>/)
    recipients.push({
      name: nameMatch ? nameMatch[1].trim() : null,
      addr: addrMatch ? addrMatch[1].trim() : null,
      type: typeMatch ? typeMatch[1].trim() : null,
    })
  }

  let signerPostClean = signerPost || ''
  if (signerPostClean.startsWith('Начальник')) {
    signerPostClean = signerPostClean.replace(/ - .*$/, '')
  }

  const entryType = docType === 'COVER_LETTER' ? 'cover_letter' : 'response'

  return {
    docType,
    entryType,
    date: docDate,
    docNum: barcode,
    from: authorShort || author,
    officer: signerName,
    officerPost: signerPostClean,
    executor: executorName,
    executorPhone,
    topic: docName,
    queryKey,
    queryNumber,
    queryDate,
    externalKey,
    attachments,
    recipients,
  }
}

export function extractHtmlText(htmlContent) {
  const cleaned = htmlContent
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return cleaned.slice(0, 8000)
}

const QUOTE_KEYWORDS = [
  'ст.', 'фз-', 'федеральн', 'закона', 'постановлени',
  'просим', 'сообща', 'уведомля', 'направля', 'предостав',
  'согласно', 'в соответствии', 'довожу', 'информиру',
  'разъясн', 'отказыва', 'установл', 'обязан',
  'взыскан', 'задолжен', 'исполнительн',
]

export function extractQuotesFromHtml(htmlText) {
  if (!htmlText) return []

  const parts = htmlText.split(/(?<=[.!?])\s+/).filter(s => s.length > 40)

  const scored = parts.map((s, i) => {
    const lower = s.toLowerCase()
    const isNoise = HEADER_NOISE.some(r => r.test(lower))
    const keywordScore = QUOTE_KEYWORDS.reduce((sum, kw) => sum + (lower.includes(kw) ? 1 : 0), 0)
    return { text: s.trim(), score: isNoise ? -1 : keywordScore, idx: i }
  })

  const candidates = scored
    .filter(s => s.score >= 0 && s.text.length > 40 && s.text.length < 500)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)

  return candidates.slice(0, 7).map(c => c.text)
}

const HEADER_NOISE = [
  /тел(?:ефон)?[.\s]*\/?\s*факс/i,
  /\bemail\b/i,
  /@\w+\.\w+/,
  /инн\b/i,
  /\bогрн\b/i,
  /\bокпо\b/i,
  /\bкпп\b/i,
  /пл\.\s+театральн/i,
  /ул\.\s+барнаульск/i,
  /г\.\s+саратов/i,
  /\(фссп\)/i,
  /\(em/i,
  /№\s*\d+\/\d+\/\d+/,
  /\bисх[.:]/i,
  /регистрацион/i,
  /код\s+доступа/i,
  /электронн/i,
]

const BODY_KEYWORDS = [
  'сообща', 'уведомля', 'направля', 'в ответ', 'рассмотрев',
  'довожу', 'по результатам', 'ставим вас', 'информиру',
  'просим', 'предоставля', 'разъясн', 'отказыва',
]

export async function analyzeWithLm(htmlText, meta) {
  const cleanBody = htmlText || meta?.topic || ''
  const textForLm = cleanBody.slice(0, 15000)

  const messages = [
    {
      role: 'system',
      content: 'Ты — юрист, защищающий права отца-плательщика алиментов.\n'
        + 'Проанализируй ОФИЦИАЛЬНЫЙ ДОКУМЕНТ от государственного органа (ФССП).\n\n'
        + 'ОСОБЕННОСТИ:\n'
        + '- Это юридически значимый документ\n'
        + '- Требуется точное изложение фактов\n'
        + '- Выявляй ФОРМАЛЬНЫЕ нарушения законодательства\n'
        + '- Обращай внимание на даты, номера, подписи, ссылки на законы\n\n'
        + 'ИЗВЛЕКИ:\n'
        + '- Суть документа (кратко, 1-7 предложений)\n'
        + '- 5-7 самых важных дословных предложений из текста (ключевые факты, даты, решения)\n'
        + '- Конкретные нарушения законодательства (если есть)\n'
        + '- Дату документа\n'
        + '- Ведомство-отправитель\n'
        + '- 3-5 тегов (ключевых слов) для категоризации — на русском, в нижнем регистре, через подчёркивание\n\n'
        + 'Ответь ТОЛЬКО JSON без пояснений:\n'
        + '{\n'
        + '  "summary": "Краткое объективное изложение содержания документа",\n'
        + '  "keySentences": ["самое важное предложение из текста", "второе по важности"],\n'
        + '  "quotes": ["то же что keySentences — список дословных предложений"],\n'
        + '  "violations": ["описание нарушения 1", "описание нарушения 2"],\n'
        + '  "documentDate": "YYYY-MM-DD",\n'
        + '  "senderAgency": "Полное название ведомства-отправителя",\n'
        + '  "tags": ["teg1", "teg2", "teg3"]\n'
        + '}',
    },
    {
      role: 'user',
      content: `СОДЕРЖАНИЕ ДОКУМЕНТА:\n${textForLm}`,
    },
  ]

  try {
    const response = await queryLmStudio({ messages, temperature: 0.2, maxTokens: 4096 })
    const cleaned = response.replace(/```json\s*/g, '').replace(/```\s*$/g, '').trim()
    const parsed = JSON.parse(cleaned)
    const keySentences = Array.isArray(parsed.keySentences) ? parsed.keySentences : []
    const quotes = Array.isArray(parsed.quotes) ? parsed.quotes : keySentences
    const tags = Array.isArray(parsed.tags) ? parsed.tags.slice(0, 7) : []
    return {
      summary: parsed.summary?.slice(0, 500) || extractSummary(htmlText),
      keySentences: keySentences.slice(0, 7),
      quotes: quotes.slice(0, 7),
      violations: Array.isArray(parsed.violations) ? parsed.violations : [],
      documentDate: parsed.documentDate || meta?.date || '',
      senderAgency: parsed.senderAgency || meta?.from || '',
      tags,
    }
  } catch (err) {
    logger.warn('LM analysis failed, using fallback', { error: err.message })
    const fallbackQuotes = extractQuotesFromHtml(htmlText)
    return {
      summary: extractSummary(htmlText),
      keySentences: fallbackQuotes,
      quotes: fallbackQuotes,
      violations: [],
      documentDate: meta?.date || '',
      senderAgency: meta?.from || '',
      tags: [],
    }
  }
}

export function extractSummary(htmlText) {
  if (!htmlText) return ''

  const lines = htmlText.split(/(?<=[.!?])\s+/).filter(Boolean)
  const cleaned = lines.map(l => l.trim()).filter(l => {
    const lower = l.toLowerCase()
    return l.length > 40 && !HEADER_NOISE.some(r => r.test(lower))
  })

  if (cleaned.length === 0) return htmlText.slice(0, 400)

  const bodyLines = []
  let started = false
  for (const line of cleaned) {
    const lower = line.toLowerCase()
    if (!started && BODY_KEYWORDS.some(kw => lower.includes(kw))) {
      started = true
    }
    if (started) {
      bodyLines.push(line)
      if (bodyLines.length >= 7) break
    }
  }

  if (bodyLines.length === 0) {
    return cleaned.slice(0, 5).join(' ').slice(0, 500)
  }

  return bodyLines.slice(0, 10).join(' ')
}

export async function processFsspArchive(zipBuffer, originalFilename) {
  const zip = new AdmZip(zipBuffer)
  const entries = zip.getEntries()

  let xmlContent = null
  let htmlContent = null
  let sigContent = null
  const attachments = []

  for (const entry of entries) {
    const name = entry.entryName.toLowerCase()
    const data = entry.getData()

    if (name.endsWith('.xml') && !name.includes('manifest')) {
      xmlContent = entry.getData().toString('utf-8')
    } else if (name.endsWith('.html') && !name.includes('manifest')) {
      htmlContent = entry.getData().toString('utf-8')
    } else if (name.endsWith('.sig')) {
      sigContent = entry.getData()
    } else if (name.endsWith('.odt') || name.endsWith('.pdf') || name.endsWith('.doc') || name.endsWith('.docx')) {
      attachments.push({ name: entry.entryName, data: entry.getData() })
    }
  }

  let meta = null
  let htmlText = null

  if (xmlContent) {
    meta = parseMetadata(xmlContent)
  }

  if (htmlContent) {
    htmlText = extractHtmlText(htmlContent)
  }

  const lmResult = htmlText ? await analyzeWithLm(htmlText, meta) : { summary: '', quotes: [], keySentences: [], violations: [], documentDate: '', senderAgency: '', tags: [] }

  return {
    meta,
    htmlText,
    sigContent,
    attachments,
    parsed: {
      date: lmResult.documentDate || meta?.date || null,
      type: meta?.entryType || 'response',
      from: lmResult.senderAgency || meta?.from || null,
      officer: meta?.officer || null,
      officerPost: meta?.officerPost || null,
      executor: meta?.executor || null,
      topic: meta?.topic?.slice(0, 300) || 'FSSP архив',
      doc_num: meta?.docNum || null,
      summary: lmResult.summary || meta?.topic?.slice(0, 300) || 'FSSP архив',
      quotes: lmResult.quotes,
      keySentences: lmResult.keySentences,
      violations: lmResult.violations,
      senderAgency: lmResult.senderAgency,
      tags: lmResult.tags || [],
      queryKey: meta?.queryKey || null,
      attachments: meta?.attachments || [],
    },
  }
}

export async function saveAttachments(attachments, baseDir = null) {
  const dir = baseDir || path.resolve(config.paths.referenceFiles, 'attachments', 'receipts')
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true })
  }

  const saved = []
  for (const att of attachments) {
    const filePath = path.resolve(dir, att.name)
    try {
      await writeFile(filePath, att.data)
      saved.push({ name: att.name, path: filePath })
      logger.info(`Attachment saved: ${filePath}`)
    } catch (err) {
      logger.error(`Failed to save attachment ${att.name}: ${err.message}`)
    }
  }
  return saved
}
