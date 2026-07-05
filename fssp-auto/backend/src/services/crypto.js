import { createCipheriv, createDecipheriv, randomBytes, createHash, generateKeyPairSync } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.js'

const KEY_PATH = path.resolve(config.paths.projectRoot, 'encryption.key')
const ALGO = 'aes-256-gcm'
const KEY_BYTES = 32
const IV_BYTES = 16
const TAG_BYTES = 16

async function loadOrCreateKey() {
  try {
    return await readFile(KEY_PATH)
  } catch {
    const key = randomBytes(KEY_BYTES)
    await writeFile(KEY_PATH, key, { mode: 0o600 })
    return key
  }
}

export async function encrypt(plaintext) {
  const key = await loadOrCreateKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return { data: enc.toString('hex'), iv: iv.toString('hex'), tag: tag.toString('hex') }
}

export async function decrypt(encrypted) {
  const key = await loadOrCreateKey()
  const iv = Buffer.from(encrypted.iv, 'hex')
  const tag = Buffer.from(encrypted.tag, 'hex')
  const data = Buffer.from(encrypted.data, 'hex')
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(tag)
  return decipher.update(data) + decipher.final('utf-8')
}
