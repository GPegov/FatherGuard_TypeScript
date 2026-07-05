import { readFile, writeFile, mkdir, readdir, copyFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { config } from '../config.js'
import { logger } from './logger.js'

const ROOT = config.paths.referenceFiles
const BACKUPS_DIR = config.paths.backupDir
const MAX_BACKUPS = 50

const WATCHED_FILES = [
  'Chronicle.json',
  'Prompt.txt',
  'Ключевые_факты.md',
  'Статьи СК РФ по алиментам.txt',
  'FSSP_Workflow.md',
  'Qwen_FSSP.md',
  'PROMPT_НОВАЯ_МОДЕЛЬ.md',
]

function getTimestamp() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const h = String(now.getHours()).padStart(2, '0')
  const min = String(now.getMinutes()).padStart(2, '0')
  const s = String(now.getSeconds()).padStart(2, '0')
  return `${y}-${m}-${d}_${h}-${min}-${s}`
}

export async function createBackup(label = 'auto') {
  const timestamp = getTimestamp()
  const backupDir = path.resolve(BACKUPS_DIR, `${timestamp}_${label}`)

  await mkdir(backupDir, { recursive: true })

  const manifest = {
    createdAt: new Date().toISOString(),
    label,
    files: [],
  }

  for (const filename of WATCHED_FILES) {
    const srcPath = path.resolve(ROOT, filename)
    if (!existsSync(srcPath)) continue

    const destPath = path.resolve(backupDir, filename)
    try {
      await copyFile(srcPath, destPath)
      manifest.files.push({ name: filename, status: 'ok' })
    } catch (err) {
      manifest.files.push({ name: filename, status: `error: ${err.message}` })
    }
  }

  await writeFile(
    path.resolve(backupDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8',
  )

  logger.info(`Backup created: ${timestamp}_${label} (${manifest.files.length} files)`)
  await pruneOldBackups()

  return { backupDir, timestamp, manifest }
}

export async function listBackups() {
  if (!existsSync(BACKUPS_DIR)) {
    await mkdir(BACKUPS_DIR, { recursive: true })
    return []
  }

  const dirs = await readdir(BACKUPS_DIR, { withFileTypes: true })
  const backups = []

  for (const dir of dirs) {
    if (!dir.isDirectory()) continue
    const manifestPath = path.resolve(BACKUPS_DIR, dir.name, 'manifest.json')
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf-8'))
      backups.push({
        id: dir.name,
        createdAt: manifest.createdAt,
        label: manifest.label,
        files: manifest.files?.length || 0,
      })
    } catch {
      backups.push({
        id: dir.name,
        createdAt: dir.name.slice(0, 19),
        label: 'unknown',
        files: 0,
      })
    }
  }

  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function restoreBackup(backupId) {
  const backupDir = path.resolve(BACKUPS_DIR, backupId)
  if (!existsSync(backupDir)) {
    throw new Error(`Бэкап ${backupId} не найден`)
  }

  const manifestPath = path.resolve(backupDir, 'manifest.json')
  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf-8'))
  } catch {
    throw new Error(`manifest.json не найден в бэкапе ${backupId}`)
  }

  await createBackup(`before_restore_${backupId}`)

  const restored = []
  for (const fileEntry of manifest.files) {
    const backupFile = path.resolve(backupDir, fileEntry.name)
    const targetFile = path.resolve(ROOT, fileEntry.name)
    try {
      await copyFile(backupFile, targetFile)
      restored.push({ name: fileEntry.name, status: 'restored' })
    } catch (err) {
      restored.push({ name: fileEntry.name, status: `error: ${err.message}` })
    }
  }

  logger.info(`Backup restored: ${backupId} (${restored.length} files)`)
  return { backupId, restored }
}

export async function getBackupDetails(backupId) {
  const backupDir = path.resolve(BACKUPS_DIR, backupId)
  if (!existsSync(backupDir)) return null

  const manifestPath = path.resolve(backupDir, 'manifest.json')
  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf-8'))

    const files = []
    for (const fileEntry of manifest.files) {
      const filePath = path.resolve(backupDir, fileEntry.name)
      try {
        const content = await readFile(filePath, 'utf-8')
        files.push({
          name: fileEntry.name,
          status: fileEntry.status,
          chars: content.length,
          preview: content.slice(0, 200),
        })
      } catch {
        files.push({ name: fileEntry.name, status: 'unreadable' })
      }
    }

    return {
      id: backupId,
      createdAt: manifest.createdAt,
      label: manifest.label,
      files,
    }
  } catch {
    return null
  }
}

async function pruneOldBackups() {
  try {
    const dirs = await readdir(BACKUPS_DIR, { withFileTypes: true })
    const backupDirs = dirs
      .filter(d => d.isDirectory())
      .map(d => ({ name: d.name, path: path.resolve(BACKUPS_DIR, d.name) }))
      .sort((a, b) => a.name.localeCompare(b.name))

    while (backupDirs.length > MAX_BACKUPS) {
      const oldest = backupDirs.shift()
      await rm(oldest.path, { recursive: true, force: true })
    }
  } catch {
    // ignore cleanup errors
  }
}
