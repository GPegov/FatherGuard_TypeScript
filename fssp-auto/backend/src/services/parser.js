import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

export async function parseFile(filePath) {
  const ext = extname(filePath).toLowerCase()

  if (ext === '.txt') {
    return await readFile(filePath, 'utf-8')
  }

  if (ext === '.pdf') {
    try {
      const pdfParse = (await import('pdf-parse')).default
      const buffer = await readFile(filePath)
      const data = await pdfParse(buffer)
      return data.text
    } catch {
      throw new Error('Не удалось извлечь текст из PDF')
    }
  }

  throw new Error(`Неподдерживаемый формат: ${ext}`)
}
