import { z } from 'zod'
import { AppError } from '../middleware/errorHandler.js'

export const entrySchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Формат даты: YYYY-MM-DD'),
  type: z.enum(['response', 'cover_letter', 'complaint', 'payment', 'execution_action', 'other']),
  direction: z.enum(['incoming', 'outgoing']).optional().default('incoming'),
  from: z.string().max(300).optional().default(''),
  officer: z.string().max(200).nullable().optional(),
  doc_num: z.string().max(100).nullable().optional(),
  ref: z.array(z.string()).optional().default([]),
  topic: z.string().max(500).optional().default(''),
  exec_prod: z.string().max(100).nullable().optional(),
  amount: z.number().nullable().optional(),
  summary: z.string().max(5000).optional().default(''),
  tags: z.array(z.string()).optional().default([]),
  doc_id: z.string().nullable().optional(),
  extended: z.record(z.unknown()).optional().default({}),
})

export const parseTextSchema = z.object({
  text: z.string().min(1, 'Текст обязателен').max(100000, 'Текст слишком большой'),
})

export const complaintGenerateSchema = z.object({
  target: z.string().min(1, 'Адресат обязателен').max(300),
  violations: z.array(z.object({
    desc: z.string(),
    law: z.string(),
    severity: z.string().optional(),
  })).optional().default([]),
  context: z.string().max(5000).optional(),
  entryIds: z.array(z.string()).optional(),
})

export const backupCreateSchema = z.object({
  label: z.string().max(200).optional().default('manual'),
})

export function validate(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      const details = result.error.issues.map(i => ({
        field: i.path.join('.'),
        message: i.message,
      }))
      throw new AppError('Ошибка валидации', 400, details)
    }
    req.body = result.data
    next()
  }
}
