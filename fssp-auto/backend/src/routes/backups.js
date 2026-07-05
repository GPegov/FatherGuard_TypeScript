import { Router } from 'express'
import { createBackup, listBackups, restoreBackup, getBackupDetails } from '../services/backupService.js'
import { AppError } from '../middleware/errorHandler.js'
import { validate, backupCreateSchema } from '../services/validator.js'

const router = Router()

router.post('/create', validate(backupCreateSchema), async (req, res, next) => {
  try {
    const label = req.body.label
    const result = await createBackup(label)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.get('/', async (_req, res, next) => {
  try {
    const backups = await listBackups()
    res.json({ backups })
  } catch (err) {
    next(err)
  }
})

router.get('/:id', async (req, res, next) => {
  try {
    const details = await getBackupDetails(req.params.id)
    if (!details) throw new AppError('Бэкап не найден', 404)
    res.json(details)
  } catch (err) {
    next(err)
  }
})

router.post('/:id/restore', async (req, res, next) => {
  try {
    const result = await restoreBackup(req.params.id)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

export default router
