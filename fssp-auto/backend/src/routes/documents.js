import { Router } from 'express'
import multer from 'multer'
import os from 'node:os'
import path from 'node:path'
import { unlink } from 'node:fs/promises'
import { readFile } from 'node:fs/promises'
import { parseFile } from '../services/parser.js'
import { extractMetadata, extractLaws, extractQuotes } from '../services/extractor.js'
import { loadChronicle, saveChronicle } from '../services/chronicleStore.js'
import { processFsspArchive, saveAttachments } from '../services/unpacker.js'
import { validate, parseTextSchema } from '../services/validator.js'
import { logger } from '../services/logger.js'
import { config } from '../config.js'

const router = Router()
const upload = multer({ dest: os.tmpdir() })

router.post('/upload', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new AppError('Файл не предоставлен', 400)
    }

    const ext = path.extname(req.file.originalname).toLowerCase()

    if (ext === '.zip') {
      const zipBuffer = await readFile(req.file.path)
      const result = await processFsspArchive(zipBuffer, req.file.originalname)

      await unlink(req.file.path).catch(() => {})

      if (result.attachments.length > 0) {
        const saved = await saveAttachments(result.attachments)
        result.savedAttachments = saved
      }

      logger.info(`ZIP processed: ${req.file.originalname}`, {
        type: result.parsed.type,
        officer: result.parsed.officer,
        attachments: result.attachments.length,
      })

      return res.json({
        ...result.parsed,
        rawLength: result.htmlText?.length || 0,
        isArchive: true,
      })
    }

    const text = await parseFile(req.file.path)
    await unlink(req.file.path).catch(() => {})

    const meta = extractMetadata(text)

    await loadChronicle()

    res.json({
      ...meta,
      summary: text.slice(0, 300),
      rawLength: text.length,
      isArchive: false,
    })
  } catch (err) {
    next(err)
  }
})

router.post('/parse', validate(parseTextSchema), async (req, res, next) => {
  try {
    const { text } = req.body
    const meta = extractMetadata(text)
    const quotes = extractQuotes(text)
    const laws = extractLaws(text)

    await loadChronicle()

    res.json({
      date: meta.date,
      doc_num: meta.doc_num,
      from: meta.from,
      officer: meta.officer,
      topic: meta.topic,
      type: meta.type,
      laws,
      quotes,
      summary: text.slice(0, 300),
    })
  } catch (err) {
    next(err)
  }
})

router.get('/raw/*', async (req, res, next) => {
  try {
    const docPath = req.params[0]
    logger.info(`documents/raw called: path="${docPath}"`)

    // Map doc_id patterns to actual folders
    const normalized = (docPath || '').replace(/^documents\//, 'Documents/')
    const projectRoot = path.dirname(config.paths.chronicle)
    const resolved = path.resolve(projectRoot, normalized)

    // Security: must stay within project root
    if (!resolved.startsWith(projectRoot)) {
      throw new AppError('Доступ запрещён', 403)
    }

    const text = await readFile(resolved, 'utf-8')
    res.json({ content: text, filename: path.basename(normalized) })
  } catch (err) {
    logger.error(`documents/raw error: ${err.message} code=${err.code}`)
    if (err.code === 'ENOENT') {
      next(new AppError('Файл не найден', 404))
    } else if (err instanceof AppError) {
      next(err)
    } else {
      next(new AppError(`Ошибка чтения файла: ${err.message}`, 500))
    }
  }
})

export default router
