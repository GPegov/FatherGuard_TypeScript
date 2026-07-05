import { readFile, writeFile } from 'node:fs/promises'
import { createBackup } from './backupService.js'
import { config } from '../config.js'

const CHRONICLE_PATH = config.paths.chronicle

let cache = null

export async function loadChronicle() {
  if (cache) return cache

  const raw = await readFile(CHRONICLE_PATH, 'utf-8')
  cache = JSON.parse(raw)
  return cache
}

export function getChroniclePath() {
  return CHRONICLE_PATH
}

export function invalidateCache() {
  cache = null
}

export async function saveChronicle(data) {
  await createBackup('chronicle_autosave')
  const raw = JSON.stringify(data, null, 2)
  await writeFile(CHRONICLE_PATH, raw, 'utf-8')
  cache = data
  return data
}

export function getEntryById(id) {
  if (!cache) return null
  return cache.entries.find(e => e.id === id) || null
}

export function getFilteredEntries({ type, direction, from, officer, tag, year } = {}) {
  if (!cache) return []

  let result = [...cache.entries]

  if (type) result = result.filter(e => e.type === type)
  if (direction) result = result.filter(e => e.direction === direction)
  if (from) result = result.filter(e => e.from?.toLowerCase().includes(from.toLowerCase()))
  if (officer) result = result.filter(e => e.officer?.toLowerCase().includes(officer.toLowerCase()))
  if (tag) result = result.filter(e => e.tags?.includes(tag))
  if (year) result = result.filter(e => e.date?.startsWith(String(year)))

  return result.sort((a, b) => a.date.localeCompare(b.date))
}

export function getStatistics() {
  if (!cache) return {}

  const entries = cache.entries
  return {
    total: entries.length,
    byType: entries.reduce((acc, e) => {
      acc[e.type] = (acc[e.type] || 0) + 1
      return acc
    }, {}),
    totalAmounts: entries.filter(e => e.amount != null).reduce((sum, e) => sum + e.amount, 0),
    uniqueOfficers: [...new Set(entries.filter(e => e.officer).map(e => e.officer))].length,
    uniqueExecProds: [...new Set(entries.filter(e => e.exec_prod).map(e => e.exec_prod))].length,
    byYear: entries.reduce((acc, e) => {
      const year = e.date?.slice(0, 4)
      if (year) acc[year] = (acc[year] || 0) + 1
      return acc
    }, {}),
  }
}
