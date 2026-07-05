import { loadChronicle } from './chronicleStore.js'
import { queryLmStudio } from './lmClient.js'
import { buildSystemPrompt } from './promptBuilder.js'

const DETAILED_YEARS = 2
const CURRENT_YEAR = new Date().getFullYear()

function buildChronicleContext(entries, keyFactsText) {
  const recentCutoff = CURRENT_YEAR - DETAILED_YEARS
  const recent = []
  const old = []
  const byYear = {}

  for (const entry of entries) {
    const year = parseInt(entry.date?.slice(0, 4))
    if (!year) continue

    if (!byYear[year]) byYear[year] = []
    byYear[year].push(entry)

    if (year >= recentCutoff) {
      recent.push(entry)
    } else {
      old.push(entry)
    }
  }

  let result = []

  if (recent.length > 0) {
    result.push(`=== ПОДРОБНАЯ ХРОНИКА (${recentCutoff}-${CURRENT_YEAR} гг.) ===`)
    result.push(`Всего записей: ${recent.length}`)
    result.push('')

    for (const entry of recent) {
      const tags = entry.tags?.length ? ` [${entry.tags.slice(0, 5).join(', ')}]` : ''
      const refs = entry.ref?.length ? ` → св. ${entry.ref.slice(0, 3).join(', ')}${entry.ref.length > 3 ? '...' : ''}` : ''
      const laws = entry.laws?.length ? ` | Закон: ${entry.laws.slice(0, 2).join(', ')}` : ''

      result.push(`[${entry.date}] ${entry.type.toUpperCase()} | ${entry.direction}`)
      result.push(`   От: ${entry.from}${entry.officer ? ` / ДЛ: ${entry.officer}` : ''}`)
      result.push(`   Тема: ${entry.topic}`)
      result.push(`   Суть: ${entry.summary?.slice(0, 400) || '—'}`)
      if (entry.amount != null) result.push(`   Сумма: ${entry.amount.toLocaleString('ru-RU')} руб.`)
      result.push(`   ${refs}${laws}${tags}`)
      if (entry.doc_id) result.push(`   Файл: ${entry.doc_id}`)
      result.push('')
    }
  }

  if (old.length > 0) {
    result.push(`=== СВОДКА ПО СТАРЫМ СОБЫТИЯМ (до ${recentCutoff} г.) ===`)
    result.push(`Всего записей: ${old.length}`)

    for (const [year, yearEntries] of Object.entries(byYear).sort()) {
      if (parseInt(year) >= recentCutoff) continue

      const types = {}
      let totalAmount = 0
      const officers = new Set()
      const prods = new Set()

      for (const e of yearEntries) {
        types[e.type] = (types[e.type] || 0) + 1
        if (e.amount != null) totalAmount += e.amount
        if (e.officer) officers.add(e.officer)
        if (e.exec_prod) prods.add(e.exec_prod)
      }

      const typeSummary = Object.entries(types)
        .map(([t, c]) => `${t}: ${c}`)
        .join(', ')

      result.push(`${year}: ${yearEntries.length} записей (${typeSummary}), сумма: ${totalAmount.toLocaleString('ru-RU')} руб.`)
      result.push(`   Должностные лица: ${[...officers].join(', ') || '—'}`)
      result.push(`   ИП: ${[...prods].join(', ') || '—'}`)

      const importantEntries = yearEntries
        .filter(e => e.tags?.some(t => t.includes('КЛЮЧЕВАЯ') || t.includes('ПОЛНОЕ') || t === 'алименты'))
      if (importantEntries.length > 0) {
        result.push(`   Ключевые:`)
        for (const e of importantEntries.slice(0, 3)) {
          result.push(`     [${e.date}] ${e.topic}${e.amount != null ? ` (${e.amount.toLocaleString('ru-RU')} руб.)` : ''}`)
        }
      }
      result.push('')
    }

    if (keyFactsText) {
      result.push(`=== КЛЮЧЕВЫЕ ФАКТЫ ЗА ВЕСЬ ПЕРИОД ===`)
      const sections = [
        'РАЗДЕЛ 1: ПОГАСИТЕЛЬНЫЕ ПЛАТЕЖИ 2024 ГОДА',
        'РАЗДЕЛ 2: ОТСУТСТВИЕ ЗАДОЛЖЕННОСТИ ПОСЛЕ ПОГАШЕНИЯ',
        'РАЗДЕЛ 6: ПРОТИВОРЕЧИЯ В ПОСТАНОВЛЕНИИ ОТ 01.04.2026',
        'РАЗДЕЛ 9: НАРУШЕНИЯ СО СТОРОНЫ ФССП',
        'РАЗДЕЛ 10: КЛЮЧЕВЫЕ ДАТЫ',
        'РАЗДЕЛ 11: НОРМАТИВНЫЕ ССЫЛКИ',
      ]
      for (const section of sections) {
        const idx = keyFactsText.indexOf(section)
        if (idx !== -1) {
          const endIdx = keyFactsText.indexOf('\n\n', idx + 100)
          result.push(keyFactsText.slice(idx, endIdx !== -1 ? endIdx : idx + 600).trim())
          result.push('')
        }
      }
    }
  }

  return result.join('\n')
}

export async function generateComplaint({ target, violations, context, entryIds } = {}) {
  const chronicle = await loadChronicle()
  const systemPrompt = await buildSystemPrompt()

  const keyFactsText = extractKeyFactsText(systemPrompt)
  const chronicleText = buildChronicleContext(chronicle.entries, keyFactsText)

  const applicant = chronicle.applicant
  const relatedEntries = []

  if (entryIds && entryIds.length > 0) {
    for (const id of entryIds) {
      const entry = chronicle.entries.find(e => e.id === id)
      if (entry) relatedEntries.push(entry)
    }
  }

  if (violations && violations.length > 0) {
    for (const v of violations) {
      for (const key of ['relatedEntryId', 'responseEntryId']) {
        const id = v[key]
        if (id) {
          const entry = chronicle.entries.find(e => e.id === id)
          if (entry && !relatedEntries.find(r => r.id === entry.id)) {
            relatedEntries.push(entry)
          }
        }
      }
    }
  }

  const userContent = buildUserMessage({
    target,
    violations,
    context,
    applicant,
    relatedEntries,
    chronicleText,
  })

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ]

  const text = await queryLmStudio({ messages })

  return {
    text,
    target,
    violations: violations || [],
    generatedAt: new Date().toISOString(),
    entryIds: relatedEntries.map(e => e.id),
  }
}

function extractKeyFactsText(systemPrompt) {
  const marker = '=== КЛЮЧЕВЫЕ ФАКТЫ ДЕЛА ==='
  const idx = systemPrompt.indexOf(marker)
  if (idx === -1) return null
  const nextSection = systemPrompt.indexOf('===', idx + 100)
  return systemPrompt.slice(idx, nextSection !== -1 ? nextSection : idx + 5000)
}

function buildUserMessage({ target, violations, context, applicant, relatedEntries, chronicleText }) {
  let parts = []

  parts.push(`СОСТАВЬ ЖАЛОБУ`)
  parts.push(`Куда: "${target}"`)
  parts.push('')

  parts.push(`ДАННЫЕ ЗАЯВИТЕЛЯ:`)
  parts.push(`ФИО: ${applicant?.fullName || 'Пегов Геннадий Васильевич'}`)
  parts.push(`Адрес: ${applicant?.address || 'г. Саратов, ул. им. Азина В.М., д. 32а, кв. 33'}`)
  parts.push(`Email: ${applicant?.email || '0280029@bk.ru'}`)
  parts.push(`СНИЛС: ${applicant?.snils || '14336235743'}`)
  parts.push(`Дата рождения: ${applicant?.birthDate || '03.11.1988'}`)
  parts.push('')

  parts.push(`ХРОНИКА СОБЫТИЙ:`)
  parts.push(chronicleText)
  parts.push('')

  if (violations && violations.length > 0) {
    parts.push(`НАРУШЕНИЯ (включить в жалобу):`)
    for (const v of violations) {
      const icon = v.severity === 'high' ? '❗' : '⚠'
      parts.push(`${icon} ${v.desc} [${v.law}]`)
    }
    parts.push('')
  }

  if (relatedEntries.length > 0) {
    parts.push(`ПОЛНЫЕ ЗАПИСИ ПО НАРУШЕНИЯМ:`)
    for (const entry of relatedEntries.slice(0, 5)) {
      parts.push(`[${entry.date}] ${entry.type.toUpperCase()}`)
      parts.push(`   ${entry.summary || entry.topic || ''}`)
      if (entry.extended?.quotes?.length) {
        for (const q of entry.extended.quotes.slice(0, 2)) {
          parts.push(`   > ${q.slice(0, 200)}`)
        }
      }
      if (entry.extended?.events?.length) {
        for (const ev of entry.extended.events.slice(0, 3)) {
          parts.push(`   • ${ev.date}: ${ev.desc}`)
        }
      }
      parts.push('')
    }
  }

  if (context) {
    parts.push(`ДОПОЛНИТЕЛЬНАЯ ИНФОРМАЦИЯ ОТ ЗАЯВИТЕЛЯ:`)
    parts.push(context)
    parts.push('')
  }

  parts.push(`ТРЕБОВАНИЯ К ФОРМАТУ ЖАЛОБЫ:`)
  parts.push(`- Сплошной связный текст БЕЗ внутренних заголовков (I., II., III.)`)
  parts.push(`- Официально-деловой стиль, обезличенный`)
  parts.push(`- Вместо "Я" → "Мною", "Заявителем"`)
  parts.push(`- Ссылки на законы вплетены в текст`)
  parts.push(`- Термин "депозитарный счёт" (НЕ "депозитный")`)
  parts.push(`- Различать: статус "должник" vs наличие задолженности`)
  parts.push(`- Требования нумерованным списком после "ПРОШУ"`)
  parts.push(`- В конце: дата и место для подписи`)

  return parts.join('\n')
}

export async function analyzeViolationsWithLm(entries) {
  const systemPrompt = await buildSystemPrompt()
  const keyFactsText = extractKeyFactsText(systemPrompt)
  const chronicleText = buildChronicleContext(entries, keyFactsText)

  const userContent = `Проанализируй хронологию взаимодействия с ФССП и Прокуратурой. Выяви нарушения сроков и процедур.

Проверь:
1. На каждую жалобу (complaint) — был ли ответ в срок:
   - в ФССП → 10 рабочих дней (ст. 123 ФЗ-229)
   - в прокуратуру → 30 календарных дней (ст. 10 ФЗ-59)
2. Противоречия в расчётах задолженности
3. Нарушения ст. 102 ФЗ-229, ст. 113 СК РФ, ст. 14 ФЗ-229

ХРОНИКА:
${chronicleText}

Ответь только JSON-массивом:
[
  { "severity": "high|medium|low", "law": "статья", "desc": "описание", "relatedEntryId": null }
]

Если нарушений нет — []. Только JSON.`

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ]

  try {
    const response = await queryLmStudio({ messages, temperature: 0.1, maxTokens: 4096 })
    const cleaned = response.replace(/```json\s*/g, '').replace(/```\s*$/g, '').trim()
    const parsed = JSON.parse(cleaned)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
