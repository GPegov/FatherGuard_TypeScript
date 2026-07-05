import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

dotenv.config()

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  isDev: (process.env.NODE_ENV || 'development') === 'development',
  lm: {
    url: process.env.LM_URL || 'http://localhost:1234',
    model: process.env.LM_MODEL || 'ornith-1.0-9b',
  },
  paths: {
    chronicle: path.resolve(__dirname, process.env.CHRONICLE_PATH || '../../../Chronicle.json'),
    backupDir: path.resolve(__dirname, process.env.BACKUP_DIR || '../../../backups'),
    referenceFiles: path.resolve(__dirname, '../../../'),
    projectRoot: path.resolve(__dirname, '../../../'),
    documentsDir: path.resolve(__dirname, process.env.DOCUMENTS_DIR || '../../../Documents'),
  },
  log: {
    level: process.env.LOG_LEVEL || 'info',
  },
}
