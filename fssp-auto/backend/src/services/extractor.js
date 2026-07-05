const DATE_PATTERNS = [
  /(\d{2})[.](\d{2})[.](\d{4})/g,
  /(\d{4})-(\d{2})-(\d{2})/g,
]

const OFFICER_PATTERNS = [
  /судебны[йм]\s+пристав[ом]?[-]?исполнител[яь]\s+([А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.[А-ЯЁ]\.)/,
  /судебны[йм]\s+пристав[ом]?[-]?исполнител[яь]\s+([А-ЯЁ][а-яё]+\s+[А-ЯЁ][а-яё]+\s+[А-ЯЁ][а-яё]+)/,
  /пристав[ом]?[-]?исполнител[яь]\s+([А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.[А-ЯЁ]\.)/,
  /должностн[оы]м?\s+лиц[оа]м?\s+([А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.[А-ЯЁ]\.)/,
  /([А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.[А-ЯЁ]\.)\s+сообща[ею]т/,
]

const DOC_NUM_PATTERNS = [
  /(?:исх|№|номер|регистрационны[йй])[.:\s]*([\d]+\/[\d]+[-–][\d]+|\d{5}\/\d{2}\/\d+)/i,
  /№\s*([А-Я]{0,3}\d{4,6}\/\d{2,4}\/\d+-?\w*)/,
  /№\s*([А-Я]{0,3}\d{2,5}\/\d{2,5}\/[\w-]+)/,
]

const SENDER_PATTERNS = [
  { name: 'Заводское РОСП г. Саратова', pattern: /заводск[а-я]+\s+рос[пб]/i },
  { name: 'ГУФССП России по Саратовской области', pattern: /(?:главн[а-я]+\s+)?управлени[а-я]+\s+фссп\s+(?:россии\s+)?по\s+саратовско/ },
  { name: 'УФССП России по Саратовской области', pattern: /уфссп\s+россии\s+по\s+саратовско/i },
  { name: 'ФССП России (Москва)', pattern: /фссп\s+россии/i },
  { name: 'Прокуратура Заводского района г. Саратова', pattern: /прокуратур[а-я]+\s+заводск[а-я]+\s+район/i },
  { name: 'Прокуратура Саратовской области', pattern: /прокуратур[а-я]+\s+саратовско/i },
  { name: 'Прокуратура Заводского района г. Саратова', pattern: /прокуратур[а-я]+\s+район/i },
]

const TYPE_PATTERNS = [
  { type: 'complaint', keywords: ['жалоб', 'обжалован'] },
  { type: 'cover_letter', keywords: ['направля', 'направлен', 'сопроводительн'] },
  { type: 'response', keywords: ['сообща', 'ответ', 'уведомл', 'разъясн', 'информиру'] },
  { type: 'decision', keywords: ['постановлени', 'решение'] },
]

const LAW_PATTERN = /(?:ст\.|стать[яи])\s*[\d]+(?:\s+ФЗ[‑-]?\d+|(?:\s+[А-ЯЁа-яё]+)*)/gi

const THEME_STOP_WORDS = /\s*(?:Уважаем|Здравствуй|Сообща|Направля|В соответствии|Просим|Рассмотрев|Дополнительно|По результатам)/i

export function extractMetadata(text) {
  if (!text) {
    return { date: null, doc_num: null, from: null, officer: null, topic: null, type: 'response', laws: [], quotes: [] }
  }

  const date = extractDate(text)
  const doc_num = extractDocNum(text)
  const from = extractSender(text)
  const officer = extractOfficer(text)
  const topic = extractTopic(text)
  const type = extractType(text)
  const laws = extractLaws(text)
  const quotes = extractQuotes(text)

  return { date, doc_num, from, officer, topic, type, laws, quotes }
}

export function extractDate(text) {
  for (const pattern of DATE_PATTERNS) {
    pattern.lastIndex = 0
    const match = pattern.exec(text)
    if (match) {
      if (match[0].includes('-')) {
        return match[0]
      }
      const [, d, m, y] = match
      return `${y}-${m}-${d}`
    }
  }
  return null
}

export function extractDocNum(text) {
  for (const pattern of DOC_NUM_PATTERNS) {
    pattern.lastIndex = 0
    const match = pattern.exec(text)
    if (match) return match[1].trim()
  }
  return null
}

export function extractOfficer(text) {
  for (const pattern of OFFICER_PATTERNS) {
    pattern.lastIndex = 0
    const match = pattern.exec(text)
    if (match) {
      const name = match[1].trim()
      if (name.length > 5 && name.length < 60) return name
    }
  }
  return null
}

export function extractSender(text) {
  for (const { name, pattern } of SENDER_PATTERNS) {
    pattern.lastIndex = 0
    if (pattern.test(text)) return name
  }
  return null
}

export function extractType(text) {
  for (const { type, keywords } of TYPE_PATTERNS) {
    const found = keywords.some(kw => {
      const re = new RegExp(kw, 'gi')
      return re.test(text)
    })
    if (found) return type
  }
  return 'response'
}

export function extractTopic(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)

  for (const line of lines) {
    const lower = line.toLowerCase()
    if (
      lower.includes('жалоб') ||
      lower.includes('тема') ||
      lower.includes('предмет') ||
      lower.includes('касатель') ||
      lower.includes('вопрос') ||
      lower.includes('о предоставлен') ||
      lower.includes('о направлен')
    ) {
      const cleaned = line.replace(/^(?:Тема|Предмет|Касательно|О предоставлении|О направлении)[:\s]*/i, '').trim()
      if (cleaned.length > 10 && cleaned.length < 200) return cleaned
    }
  }

  for (const line of lines.slice(0, 5)) {
    if (
      line.length > 20 &&
      line.length < 200 &&
      !THEME_STOP_WORDS.test(line) &&
      !line.startsWith('http')
    ) {
      return line
    }
  }

  return null
}

export function extractLaws(text) {
  const laws = []
  LAW_PATTERN.lastIndex = 0
  let match
  while ((match = LAW_PATTERN.exec(text)) !== null) {
    const law = match[0].trim()
    if (!laws.includes(law)) laws.push(law)
  }
  return laws
}

export function extractQuotes(text) {
  const quotes = []
  const paragraphs = text.split('\n').map(l => l.trim()).filter(l => l.length > 40)

  for (const para of paragraphs) {
    if (
      para.includes('ст.') ||
      para.includes('ФЗ-') ||
      para.includes('Федеральн') ||
      para.includes('Закона') ||
      para.includes('Постановление') ||
      para.includes('Просим') ||
      para.includes('Сообща')
    ) {
      quotes.push(para)
      if (quotes.length >= 5) break
    }
  }

  return quotes
}
