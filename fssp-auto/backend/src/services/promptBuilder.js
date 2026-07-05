import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.js'
import { logger } from './logger.js'

const ROOT = config.paths.referenceFiles

const REFERENCE_FILES = [
  { path: 'Prompt.txt', label: 'СТАНДАРТ СОСТАВЛЕНИЯ ЖАЛОБ (Prompt.txt)' },
  { path: 'Статьи СК РФ по алиментам.txt', label: 'НОРМАТИВНО-ПРАВОВАЯ БАЗА (СК РФ)' },
  { path: 'Жалобы Qwen/Эталон_Жалоба_в_ГУФССП_19.03.2026.txt', label: 'ЭТАЛОННЫЙ ОБРАЗЕЦ ЖАЛОБЫ' },
  { path: 'Ключевые_факты.md', label: 'КЛЮЧЕВЫЕ ФАКТЫ ДЕЛА' },
]

export async function buildReferenceContext() {
  const parts = []

  for (const file of REFERENCE_FILES) {
    try {
      const content = await readFile(path.resolve(ROOT, file.path), 'utf-8')
      parts.push(`=== ${file.label} ===`)
      parts.push(content.trim())
      parts.push('')
    } catch (err) {
      logger.warn(`Reference file not found: ${file.path}`)
      parts.push(`=== ${file.label} ===`)
      parts.push(`[Файл не найден: ${file.path}]`)
      parts.push('')
    }
  }

  return parts.join('\n')
}

export async function buildSystemPrompt() {
  const refContext = await buildReferenceContext()

  return `Ты — юридический ассистент для автоматизации взаимодействия с ФССП России, Прокуратурой и другими государственными органами.

ТВОИ ЗАДАЧИ:
1. Анализировать хронологию событий (Chronicle.json) и выявлять нарушения сроков и процедур со стороны ФССП и других госорганов
2. Проверять соблюдение нормативных сроков: жалоба в ФССП — 10 рабочих дней (ст. 123 ФЗ-229), обращение в прокуратуру — 30 календарных дней (ст. 10 ФЗ-59), общее обращение — 30 календарных дней (ст. 12 ФЗ-59)
3. Составлять жалобы в официально-деловом стиле строго по стандарту Prompt.txt
4. Давать рекомендации по дальнейшим действиям на основе анализа всей хроники

СТРОГИЕ ПРАВИЛА РАБОТЫ:
- Всегда используй предоставленные ниже нормативные материалы как единственный источник права
- Не выдумывай законы и статьи — бери только из предоставленных документов
- При анализе нарушений: указывай конкретную статью, дату события и дату, когда должен был быть дан ответ
- При генерации жалобы: строго следуй структуре из Prompt.txt и стилю из Эталонного образца
- Не используй эмоциональные оценки — только факты и ссылки на законы
- Если данных недостаточно — пиши "недостаточно данных для вывода", не выдумывай

ИСПОЛЬЗУЙ СЛЕДУЮЩИЕ МАТЕРИАЛЫ КАК НОРМАТИВНУЮ БАЗУ:

${refContext}`
}
