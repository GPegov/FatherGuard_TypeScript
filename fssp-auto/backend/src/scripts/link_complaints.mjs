import { linkResponsesToComplaints } from '../services/emailService.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const chroniclePath = path.resolve(__dirname, '../../../../Chronicle.json')
const data = JSON.parse(fs.readFileSync(chroniclePath, 'utf-8'))

const result = await linkResponsesToComplaints(data)

data.meta.lastUpdated = new Date().toISOString()
fs.writeFileSync(chroniclePath, JSON.stringify(data, null, 2))

console.log('Присвоено номеров жалобам:', result.complaintsWithNumbers)
console.log('Создано связей:', result.linksCreated)

const complaints = data.entries.filter(e => e.type === 'complaint' && e.direction === 'outgoing' && e.doc_num)
console.log('\nЖалобы с номерами:')
complaints.sort((a,b) => a.date?.localeCompare(b.date) || 0).forEach(c => {
  console.log('  [' + c.date + '] №' + c.doc_num + ' | ' + (c.topic || '').slice(0, 60))
})

let edges = 0
for (const e of data.entries) {
  if (e.extended?.events) {
    for (const ev of e.extended.events) {
      if (ev.type === 'response_to_complaint') edges++
    }
  }
}
console.log('\nВсего response_to_complaint событий:', edges)
console.log('Всего записей:', data.entries.length)
