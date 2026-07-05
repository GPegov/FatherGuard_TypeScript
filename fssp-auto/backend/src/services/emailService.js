import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { loadChronicle, saveChronicle } from './chronicleStore.js'
import { encrypt, decrypt } from './crypto.js'
import { analyzeWithLm } from './unpacker.js'
import { logger } from './logger.js'
import { readFileSync } from 'node:fs'
import { writeFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.js'

const IMAP_HOST = 'imap.mail.ru'
const IMAP_PORT = 993
const DUMP_DIR = path.resolve(config.paths.projectRoot, 'email_dump')

// ====== ATTACHMENT TEXT EXTRACTION ======
function tryDecode(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    try {
      return new TextDecoder('windows-1251').decode(buf)
    } catch {
      return buf.toString('utf-8')
    }
  }
}

function stripHtml(html) {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

async function extractPdfText(buf) {
  try {
    const pdfParse = (await import('pdf-parse')).default
    const data = await pdfParse(buf)
    return data.text || ''
  } catch (err) {
    logger.warn('extractPdfText failed', { error: err.message, len: buf.length })
    return ''
  }
}

async function extractDocxText(buf) {
  try {
    const mammoth = await import('mammoth')
    const result = await mammoth.extractRawText({ buffer: buf })
    return result.value || ''
  } catch (err) {
    logger.warn('extractDocxText failed', { error: err.message, len: buf.length })
    return ''
  }
}

async function extractAttachmentText(attachment) {
  const name = (attachment.filename || '').toLowerCase()
  const ct = (attachment.contentType || '').toLowerCase()
  const buf = attachment.content

  if (!buf || !buf.length) return ''

  // PDF
  if (name.endsWith('.pdf') || ct.includes('pdf')) {
    return await extractPdfText(buf)
  }

  // DOCX
  if (name.endsWith('.docx') || ct.includes('wordprocessingml') || ct.includes('office.openxml')) {
    return await extractDocxText(buf)
  }

  // .doc (old Word) — try reading as text with encoding fallback
  if (name.endsWith('.doc') && !name.endsWith('.docx')) {
    return tryDecode(buf).slice(0, 15000)
  }

  // HTML
  if (name.endsWith('.html') || name.endsWith('.htm') || ct.includes('html')) {
    return stripHtml(tryDecode(buf))
  }

  // Plain text
  if (name.endsWith('.txt') || name.endsWith('.csv') || ct.includes('text/plain')) {
    return tryDecode(buf).slice(0, 30000)
  }

  // .eml — try reading as text
  if (name.endsWith('.eml')) {
    return tryDecode(buf).slice(0, 15000)
  }

  // .xlsx / .xls — try reading as text (raw)
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || ct.includes('spreadsheet')) {
    return tryDecode(buf).slice(0, 5000)
  }

  // RTF / ODT — try reading as text
  if (name.endsWith('.rtf') || name.endsWith('.odt') || name.endsWith('.xml')) {
    return tryDecode(buf).slice(0, 10000)
  }

  return ''
}
// ====== TIER 1: Domain whitelist (100% reliable) ======
function domainMatch(domain, pattern) {
  return domain === pattern || domain.endsWith('.' + pattern)
}

const GOV_DOMAINS = [
  // ФССП
  'fssprus.ru', 'fssp.gov.ru',
  // Прокуратура
  'genproc.gov.ru', 'procspb.ru', 'sarprok.ru',
  // Роспотребнадзор
  'rospotrebnadzor.ru',
  // Суды
  'sudrf.ru', 'sarmirsud.ru',
  // Госуслуги
  'gosuslugi.ru', 'gu.spb.ru', 'mta.gosuslugi.ru',
  // МинЮст
  'minjust.ru', 'minjust.gov.ru',
  // ФНС
  'nalog.ru',
  // Росреестр
  'rosreestr.ru',
  // ЦБ
  'cbr.ru',
  // Роскомнадзор
  'rkn.gov.ru',
  // Общий .gov.ru (все госорганы)
  'gov.ru',
  // Росархив
  'rusarchives.ru',
]

// ====== TIER 2: Sender name keywords (high confidence) ======
const GOV_SENDER_KEYWORDS = [
  /фссп/i,
  /fssp/i,
  /прокуратур/i,
  /роспотребнадзор/i,
  /rospotrebnadzor/i,
  /министерств/i,
  /мин(?:юст|цифр|фин|экон|просв|культ|спорт|сельхоз|оборон|внут|здрав|труд|природ|строй|пром|транс)/i,
  /федеральн(?:ая|ой|ое|ого|ый|ую|ым|ых)\s+(?:служб|агентств|казначе|бюджет)/i,
  /судебн(?:ый|ая|ое|ых|ые)\s+(?:пристав|департамент|участок|инстанц)/i,
  /департамент\s+(?:организации|обеспечения|контроля)\s+(?:и\s+)?(?:контроля|обращений)/i,
  /госуслуг/i,
  /gosuslugi/i,
  /портал\s+госуслуг/i,
  /росреестр/i,
  /rosreestr/i,
  /правительств/i,
  /администраци(?:я|и|ю|ей)\s+(?:президент|губернатор|города|област|район|край|республик)/i,
]

// ====== NON-GOVERNMENT DOMAINS (override Tier 2) ======
const NON_GOV_DOMAINS = [
  /\.ru$/i, // must be matched against known non-government second-level domains
]

// Known non-government second-level domains that are definitely commercial (override Tier 2)
const COMMERCIAL_DOMAINS = [
  /zzap\.pro/i, /avito\.ru/i, /ozon\.ru/i, /hh\.ru/i, /tokyo-city\.ru/i,
  /e\.mail\.ru/i, /cloud\.mail\.ru/i, /mail\.ru/i, /id\.mail\.ru/i,
  /cyberforum\.ru/i, /todx\.ru/i, /berezavto\.ru/i, /myparts24\.ru/i,
  /spbkoleso\.ru/i, /koleso\.ru/i, /exist\.ru/i, /raiffeisen\.ru/i,
  /email\.raiffeisen\.ru/i, /tinkoff\.ru/i, /emails\.tinkoff\.ru/i,
  /sberbank\.ru/i, /ecom\.sberbank\.ru/i, /yoomoney\.ru/i,
  /bcs\.ru/i, /subscribe\.bcs\.ru/i, /msk\.bcs\.ru/i, /bcs-bank\.ru/i,
  /pult\.ru/i, /letter\.pult\.ru/i, /eldorado\.ru/i, /e\.eldorado\.ru/i,
  /mvideo\.ru/i, /sender\.mvideo\.ru/i, /citilink\.ru/i,
  /dns-shop\.ru/i, /www\.dns-shop\.ru/i, /email\.dns-shop\.ru/i,
  /euroauto\.ru/i, /pobeda\.aero/i, /info\.pobeda\.aero/i,
  /russianpost\.ru/i, /pochta\.ru/i,
  /koreanaparts\.ru/i, /autopiter\.ru/i, /part-kom\.ru/i,
  /delimobil\.ru/i, /whoosh\.bike/i, /d\.whoosh\.bike/i,
  /yandex\.ru/i, /market\.yandex\.ru/i, /zen\.yandex\.ru/i,
  /passport\.yandex\.ru/i, /id\.yandex\.ru/i, /id\.yandex\.kz/i,
  /google\.com/i, /accounts\.google\.com/i, /gmail\.com/i,
  /github\.com/i, /netlify\.com/i, /linkedin\.com/i,
  /indeed\.com/i, /epam\.com/i,
  /getblogger\.ru/i, /artexplorer\.ru/i, /germany\.ru/i,
  /htmlacademy\.ru/i, /stepik\.org/i, /diada-arms\.ru/i,
  /alfastrah\.ru/i, /alfastrahmail\.ru/i, /sogaz-med\.ru/i,
  /lukoil-azs\.com/i, /licard-promo\.ru/i, /email\.licard-promo\.ru/i,
  /lentamail\.com/i, /ofd\.ru/i, /1-ofd\.ru/i, /chek\.pofd\.ru/i,
  /ofd-ya\.net/i, /ofd-yarus\.ru/i, /sbis\.ru/i,
  /infoind\.info/i, /discord\.com/i, /trello\.com/i,
  /rutracker\.org/i, /4pda\.to/i, /gsmforum\.ru/i,
  /notify\.vk\.com/i, /telegram\.org/i,
  /mts\.ru/i, /client\.rostelecom\.ru/i, /info\.rt\.ru/i,
  /shell\.com/i, /e\.shell\.com/i,
  /dropbox\.com/i, /evernote\.com/i, /comms\.evernote\.com/i,
  /paypal\.com/i, /mail\.paypal\.com/i, /communications\.paypal\.com/i,
  /ebay\.com/i, /reply5\.ebay\.com/i, /aliexpress\.com/i,
  /notice\.aliexpress\.com/i, /notice\.alibaba\.com/i,
  /microsoft\.com/i, /accountprotection\.microsoft\.com/i,
  /communication\.microsotf\.com/i, /mail\.onedrive\.com/i,
  /adobe\.com/i, /mail\.adobe\.com/i,
  /huggingface\.co/i, /anaconda\.com/i,
  /deepseek\.com/i, /sc\.mail\.deepseek\.com/i, /al\.mail\.deepseek\.com/i,
  /polar\.com/i, /zoogvpn\.com/i, /readyforsky\.com/i,
  /rutube\.ru/i, /youtube\.com/i,
  /habr\.com/i, /career\.habr\.com/i,
  /detmir\.ru/i, /email2\.detmir\.ru/i,
  /center-ks\.ru/i, /nti-center\.ru/i,
  /onlineinspector\.ru/i, /leadersofrussia\.ru/i, /leadersrussia\.ru/i,
  /info\.uralairlines\.ru/i, /askona\.ru/i,
  /baltzdrav\.ru/i, /mcgenesis\.ru/i,
  /activebc\.ru/i, /ugreen\.com/i,
  /autoins\.ru/i, /raiffeisen\.ru/i,
  /ipkrbs\.ru/i, /bikemap\.net/i,
  /codewars\.com/i, /avocode\.com/i,
  /discord\.com/i, /elevenlabs\.io/i,
  /deepl\.com/i, /captions\.ai/i, /m\.captions\.ai/i,
  /notifications\.getpostman\.com/i, /docker\.com/i,
  /notify\.docker\.com/i, /gitverse\.ru/i,
  /cloud\.ru/i, /disk-o\.cloud/i, /1gb\.ru/i,
  /yandex-team\.ru/i, /support\.yandex\.ru/i,
  /amspace\.eu/i, /wppg\.com/i, /futuretoday\.ru/i,
  /youdo\.com/i, /email\.youdo\.com/i, /smarttimber\.com/i,
  /appfxml\.com/i, /softcomputers\.org/i,
  /bcs-bank\.ru/i, /bgoperator\.com/i,
  /dzen\.ru/i, /shinservice-mail\.ru/i,
  /todx\.ru/i, /antiradarstrelka\.ru/i,
  /red42515\.rdock\.ru/i, /bahroma1\.ru/i,
  /sberbank\.ru/i, /alfabank\.ru/i,
  /bank\.ru/i, /vtb\.ru/i, /gazprombank\.ru/i,
  /roi\.ru/i, /uniteller\.ru/i,
  /russianhighways\.ru/i, /avtodor-tr\.ru/i, /send\.avtodor-tr\.ru/i,
  /wellauto\.ru/i, /exist\.ru/i,
  /speechpad\.ru/i, /letter\.pult\.ru/i,
  /lukoil-azs\.com/i, /licard-promo\.ru/i,
]

// ====== AGENCY MAPPING ======
function determineAgency(from, domain) {
  if (domainMatch(domain, 'fssprus.ru') || domainMatch(domain, 'fssp.gov.ru') || /фссп/i.test(from) || /fssp/i.test(from)) return 'ФССП России'
  if (domainMatch(domain, 'rospotrebnadzor.ru') || /роспотребнадзор/i.test(from)) return 'Роспотребнадзор'
  if (domainMatch(domain, 'genproc.gov.ru') || domainMatch(domain, 'procspb.ru') || domainMatch(domain, 'sarprok.ru') || /прокуратур/i.test(from)) return 'Прокуратура'
  if (domainMatch(domain, 'gosuslugi.ru') || /госуслуг/i.test(from)) return 'Госуслуги'
  if (domainMatch(domain, 'gu.spb.ru')) return 'Портал госуслуг Санкт-Петербурга'
  if (domainMatch(domain, 'minjust.ru') || domainMatch(domain, 'minjust.gov.ru') || /мин(?:юст|истерств)/i.test(from)) return 'МинЮст России'
  if (domainMatch(domain, 'sudrf.ru') || /суд/i.test(from)) return 'Суд'
  if (domainMatch(domain, 'nalog.ru')) return 'ФНС России'
  if (domainMatch(domain, 'cbr.ru')) return 'ЦБ РФ'
  if (domainMatch(domain, 'rkn.gov.ru')) return 'Роскомнадзор'
  if (domain.endsWith('.gov.ru') || domain === 'gov.ru') return 'Государственный орган'
  return 'Государственный орган'
}

function determineEntryType(subject, text) {
  const t = ((subject || '') + ' ' + (text || '')).toLowerCase()
  if (/постановление/i.test(t)) return 'decision'
  if (/ответ\s+на\s+(?:обращение|жалоб)/i.test(t)) return 'response'
  if (/уведомление/i.test(t)) return 'cover_letter'
  if (/сопроводительн/i.test(t)) return 'cover_letter'
  if (/задолженность|расчет\s+задолженности/i.test(t)) return 'execution_action'
  if (/исполнительн/i.test(t)) return 'execution_action'
  if (/информаци(?:я|ей)\s+об\s+обращении/i.test(t)) return 'response'
  return 'response'
}

function extractExecProd(text) {
  const m = text.match(/(?:\d[-\s]?)?(\d{6,20})(?:\/|\s|$)/)
  if (!m) return null
  const num = m[1]
  if (/^\d{6,20}$/.test(num)) return num
  return null
}

function extractOfficer(text) {
  const m = text.match(/(?:судебн(?:ый|ая|ого|ому|ым|ом)\s+пристав(?:-исполнител)?(?:\s+[^\s]+)?\s+)?([А-ЯЁ][а-яё]+\s+[А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+)?)/)
  return m ? m[1].trim() : null
}

function extractDocNum(text) {
  // Patterns: "№ 12345/абв/678" or "исх. № 12345" or "номер: 12345"
  const patterns = [
    /№\s*([\d/А-ЯЁA-Z-]+(?:\/[\d/А-ЯЁA-Z-]+)*)/i,
    /(?:исх|вх|входящ|исходящ)(?:\.)?\s*(?:№)?\s*([\d/А-ЯЁA-Z-]+)/i,
  ]
  for (const pattern of patterns) {
    const m = text.match(pattern)
    if (m) return m[1].trim().slice(0, 50)
  }
  return null
}

// ====== ALIMONY RELEVANCE FILTER ======
const ALIMONY_KEYWORDS = [
  /алимент/i,
  /содержани[ея]/i,
  /ребенк/i, /детей/i, /детьми/i,
  /взыскан/i, /взыскател/i,
  /исполнительн/i,
  /задолжен/i, /долг[а-я]/i,
  /судебн[ыо]?[йяе]?\s+пристав/i,
  /пристав/i,
  /фссп/i, /fssp/i,
  /удержан/i,
  /постановлени/i,
  /возбужден/i,
  /расчет\s+задолжен/i,
  /справк[аи]/i,
  /несовершеннолетн/i,
  /прожиточн/i,
  /индексаци/i,
  /неустойк/i,
  /розыск/i,
  /ограничени/i,
  /прекращени/i,
  /окончани/i,
  /жалоб/i,
  /обращен/i,
]

const ALWAYS_RELEVANT_AGENCIES = ['ФССП России', 'Прокуратура', 'Суд', 'МинЮст России']

function isAlimonyRelevant(email) {
  return ALWAYS_RELEVANT_AGENCIES.includes(email.agency)
}

export { ALWAYS_RELEVANT_AGENCIES, isAlimonyRelevant }

// ====== GOVERNMENT EMAIL IDENTIFICATION ======
function isGovernmentEmail(email) {
  const fromLower = (email.from || '').toLowerCase()
  const domain = getSenderDomain(email.from)

  // Tier 1: Domain whitelist
  if (GOV_DOMAINS.some(p => domainMatch(domain, p))) {
    return { isGov: true, tier: 1, reason: `domain:${domain}`, domain, agency: determineAgency(fromLower, domain), fromLower }
  }

  // If domain is a known commercial domain, skip Tier 2
  if (COMMERCIAL_DOMAINS.some(p => p.test(domain))) {
    return { isGov: false, tier: 0, reason: `commercial_domain:${domain}`, domain, fromLower }
  }

  // Tier 2: Sender name keywords
  if (GOV_SENDER_KEYWORDS.some(p => p.test(fromLower))) {
    const matchedKeyword = GOV_SENDER_KEYWORDS.find(p => p.test(fromLower))
    return { isGov: true, tier: 2, reason: `keyword:${matchedKeyword}`, domain, agency: determineAgency(fromLower, domain), fromLower }
  }

  return { isGov: false, tier: 0, reason: 'no_match', domain, fromLower }
}

// ====== STRUCTURED DATA EXTRACTION ======
function extractStructuredData(email) {
  const text = (email.fullText || email.text || '') + ' ' + (email.subject || '')
  const subject = email.subject || ''

  return {
    agency: email.agency || '—',
    type: determineEntryType(subject, text),
    doc_num: extractDocNum(text),
    exec_prod: extractExecProd(text),
    officer: extractOfficer(text),
  }
}

// ====== DOMAIN EXTRACTION ======
function getSenderDomain(from) {
  const match = from.match(/<([^>]+)>/) || from.match(/(\S+@\S+)/)
  const addr = match ? match[1] : from
  return addr?.split('@')[1]?.toLowerCase() || ''
}

// ====== MAILBOX SCANNER ======
const SKIP_FOLDERS = ['Спам', 'Корзина', 'Черновики', 'Отправленные']
const IMPORTANT_FOLDERS = ['INBOX', 'ФССП', 'Ответы ГУ ФССП', 'Ответы Заводской РОСП', 'Ответы Прокуратуры', 'Госуслуги', 'Налоговая', 'Кадастровая палата']

async function scanAllMailboxes(user, password, processMessage, since) {
  const client = new ImapFlow({
    host: IMAP_HOST, port: IMAP_PORT, secure: true,
    auth: { user, pass: password }, logger: false,
  })
  await client.connect()

  try {
    const mailboxes = await client.list()
    const folders = mailboxes
      .map(mb => mb.path)
      .filter(p => !SKIP_FOLDERS.includes(p))

    let totalProcessed = 0
    for (const folder of folders) {
      const status = await client.mailboxOpen(folder)
      if (!status.exists) continue

      let ids
      if (since) {
        ids = await client.search({ since })
      } else {
        ids = []
        for await (const msg of client.fetch({ uid: '1:*' }, { uid: true })) {
          ids.push(msg.uid)
        }
      }
      if (!ids.length) continue

      for await (const msg of client.fetch({ uid: ids }, { source: true })) {
        if (!msg.source) continue
        await processMessage(msg, folder)
        totalProcessed++
      }
    }
    return totalProcessed
  } finally {
    await client.logout()
  }
}

// ====== DUMP ALL EMAILS ======
export async function dumpAllEmails(user, password) {
  if (!user || !password) throw new Error('Email credentials not configured')
  await mkdir(DUMP_DIR, { recursive: true })

  const index = []

  await scanAllMailboxes(user, password, async (msg, folder) => {
    const folderSafe = folder.replace(/[\/\\]/g, '_')
    const fileName = `${folderSafe}_${msg.uid}.eml`
    await writeFile(path.join(DUMP_DIR, fileName), msg.source)

    const parsed = await simpleParser(msg.source)
    index.push({
      uid: msg.uid,
      folder,
      date: parsed.date ? parsed.date.toISOString().slice(0, 10) : '',
      from: parsed.from?.text || '',
      subject: parsed.subject || '',
      fileName,
      size: msg.source.length,
    })
  })

  const indexData = { downloaded: new Date().toISOString(), total: index.length, emails: index }
  await writeFile(path.join(DUMP_DIR, '_index.json'), JSON.stringify(indexData, null, 2))

  return { total: index.length, dumpDir: DUMP_DIR }
}

// ====== FETCH GOVERNMENT EMAILS ONLY ======
export async function getGovernmentEmails(user, password, since) {
  if (!user || !password) throw new Error('Email credentials not configured')

  const govEmails = []

  await scanAllMailboxes(user, password, async (msg, folder) => {
    const parsed = await simpleParser(msg.source)
    const from = parsed.from?.text || ''
    const subject = parsed.subject || ''
    const date = parsed.date ? parsed.date.toISOString().slice(0, 10) : ''
    const text = parsed.text || parsed.html || ''

    const email = { uid: msg.uid, folder, date, from, subject, text: text.slice(0, 15000) }

    const govCheck = isGovernmentEmail(email)
    if (!govCheck.isGov) return

    // Attach agency from govCheck so relevance filter can use it
    email.agency = govCheck.agency
    if (!isAlimonyRelevant(email)) return

    const structured = extractStructuredData({ ...email, fullText: text })

    // Extract text from attachments
    let attachmentText = ''
    const attachmentInfo = []
    if (parsed.attachments?.length) {
      for (const att of parsed.attachments) {
        const name = att.filename || 'без_имени'
        const text = await extractAttachmentText(att)
        if (text) {
          attachmentText += `\n\n=== ВЛОЖЕНИЕ: ${name} ===\n${text}`
          attachmentInfo.push({ filename: name, size: att.content?.length || 0, contentType: att.contentType })
        } else {
          attachmentInfo.push({ filename: name, size: att.content?.length || 0, contentType: att.contentType, extracted: false })
        }
      }
    }

    const combinedText = text + attachmentText

    govEmails.push({
      ...email,
      text: text.slice(0, 15000),
      combinedText: combinedText.slice(0, 30000),
      ...structured,
      ...govCheck,
      hasAttachments: !!(parsed.attachments?.length),
      attachmentNames: (parsed.attachments || []).map(a => a.filename).filter(Boolean),
      attachmentInfo,
      attachmentText: attachmentText.slice(0, 20000),
    })
  }, since)

  return govEmails.sort((a, b) => b.date?.localeCompare(a.date) || 0)
}

// ====== COMPLAINT LINK SCANNING ======
function findComplaintByDate(text, complaintsByDate) {
  const m = text.match(/На\s+№\s+\S+(?:\s*\(\S+\))?\s+от\s+(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return null
  const date = `${m[3]}-${m[2]}-${m[1]}`
  const exact = complaintsByDate[date]
  if (exact?.length) return exact[0]
  const dt = new Date(date)
  if (isNaN(dt.getTime())) return null
  for (const offset of [-1, 1]) {
    const adj = new Date(dt)
    adj.setDate(adj.getDate() + offset)
    const adjStr = adj.toISOString().slice(0, 10)
    const c = complaintsByDate[adjStr]
    if (c?.length) return c[0]
  }
  return null
}

function findComplaintByRegistrationDate(text, complaintsByDate) {
  const m = text.match(/зарегистрированное\s+(?:в\s+\S+\s+)?(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return null
  const date = `${m[3]}-${m[2]}-${m[1]}`
  const exact = complaintsByDate[date]
  if (exact?.length) return exact[0]
  const dt = new Date(date)
  if (isNaN(dt.getTime())) return null
  for (let offset = -7; offset <= 7; offset++) {
    if (offset === 0) continue
    const adj = new Date(dt)
    adj.setDate(adj.getDate() + offset)
    const adjStr = adj.toISOString().slice(0, 10)
    const c = complaintsByDate[adjStr]
    if (c?.length) return c[0]
  }
  return null
}

// ====== COMPLAINT NUMBER EXTRACTION ======
const COMPLAINT_NUMBER_PATTERNS = [
  /ID_064R_\d+/g,
  /№\s*(\d{2,6}\/\d{2}\/\d{5,})/g,
  /присвоен\s+(?:№|номер|регистрационный\s+№?)\s*([^\s,.<>")]{3,50})/gi,
  /регистрационный\s+(?:№|номер)\s*([^\s,.<>")]{3,50})/gi,
]

function extractComplaintNumbers(text) {
  if (!text) return []
  const numbers = new Set()
  for (const p of COMPLAINT_NUMBER_PATTERNS) {
    const matches = [...text.matchAll(p)]
    for (const m of matches) {
      numbers.add(m[1] || m[0])
    }
  }
  return [...numbers]
}

function isRegistrationConfirmation(text) {
  if (!text) return false
  return /присвоен\s+(?:№|номер)/i.test(text) ||
         /зарегистрировано/i.test(text) ||
         /обращение\s+успешно\s+подано/i.test(text)
}

// ====== LINK RESPONSES TO COMPLAINTS BY NUMBER ======
function readEntryDocFile(e) {
  if (!e.doc_id) return ''
  try {
    const fpath = path.resolve(config.paths.projectRoot, e.doc_id.replace(/\//g, path.sep))
    const buf = readFileSync(fpath)
    const decoder = new TextDecoder('utf-8', { fatal: false })
    return decoder.decode(buf).slice(0, 10000)
  } catch {
    return ''
  }
}

function addLink(entry, complaint, number) {
  if (entry.type === 'complaint' || complaint.id === entry.id) return false
  if (!entry.ref) entry.ref = []
  if (!entry.ref.includes(complaint.id)) entry.ref.push(complaint.id)
  if (!entry.extended) entry.extended = {}
  if (!entry.extended.events) entry.extended.events = []
  if (entry.extended.events.some(ev => ev.type === 'response_to_complaint' && ev.complaintId === complaint.id)) return false
  entry.extended.events.push({
    type: 'response_to_complaint',
    desc: `Ответ на жалобу от ${complaint.date}` + (number ? ` (№ ${number})` : ''),
    complaintId: complaint.id,
    ...(number ? { number } : {}),
  })
  return true
}

function assignDocNum(complaint, number) {
  if (!complaint.doc_num) {
    complaint.doc_num = number
    return true
  }
  return false
}

export async function linkResponsesToComplaints(data) {
  if (!data) {
    const { loadChronicle } = await import('./chronicleStore.js')
    data = await loadChronicle()
  }
  const entries = data.entries
  const complaints = entries.filter(e => e.type === 'complaint' && e.direction === 'outgoing')

  const complaintsByDate = {}
  for (const c of complaints) {
    const d = c.date
    if (!complaintsByDate[d]) complaintsByDate[d] = []
    complaintsByDate[d].push(c)
  }

  const complaintNumbers = {}
  for (const c of complaints) {
    if (c.doc_num) complaintNumbers[c.doc_num] = c
  }

  // Step 1: Build FSSP tracking number → complaint map
  // FSSP auto-notifications: "Статус Вашего электронного обращения обновился"
  // Tracking number pattern: "обращения № XXXXXXXXXX"
  const trackingNumEntries = {}  // tn -> [{id, date, status}]
  for (const e of entries) {
    if (e.from !== 'ФССП России') continue
    const m = e.topic?.match(/обращения №\s*(\d+)/)
    if (!m) continue
    const tn = m[1]
    if (!trackingNumEntries[tn]) trackingNumEntries[tn] = []
    const s = e.summary || ''
    let status = ''
    if (s.includes('Принято') && !s.includes('Зарегистрировано') && !s.includes('Передано') && !s.includes('Исполнено')) status = 'Принято'
    else if (s.includes('Зарегистрировано')) status = 'Зарегистрировано'
    else if (s.includes('Передано')) status = 'Передано'
    else if (s.includes('Исполнено')) status = 'Исполнено'
    trackingNumEntries[tn].push({ id: e.id, date: e.date, status })
  }

  // For each tracking number, find the first status update date and match to complaint
  const trackingToComplaint = {}  // tn -> complaint
  for (const [tn, entries] of Object.entries(trackingNumEntries)) {
    // Get the earliest date = when complaint was accepted
    const dates = entries.filter(e => e.status).map(e => e.date)
    if (!dates.length) continue
    const firstDate = dates.sort()[0]
    const fd = new Date(firstDate)
    let best = null, bestDiff = 99
    for (const c of complaints) {
      const diff = Math.abs(new Date(c.date) - fd) / 864e5
      if (diff <= 3 && diff < bestDiff) {
        bestDiff = diff
        best = c
      }
    }
    if (best) {
      trackingToComplaint[tn] = best
    }
    // If no match within 3 days, try wider window up to 14 days
    if (!best) {
      for (const c of complaints) {
        const diff = Math.abs(new Date(c.date) - fd) / 864e5
        if (diff <= 14 && diff < bestDiff) {
          bestDiff = diff
          best = c
        }
      }
      if (best) {
        trackingToComplaint[tn] = best
      }
    }
  }

  // Link FSSP auto-notifications to their complaint
  for (const [tn, complaint] of Object.entries(trackingToComplaint)) {
    for (const eInfo of trackingNumEntries[tn]) {
      const entry = entries.find(e => e.id === eInfo.id)
      if (entry && addLink(entry, complaint, tn)) {
        // first time we linked this complaint → log
      }
    }
  }

  // Step 2: Extract Прокуратура complaint IDs from "Обращение успешно подано" and match to complaints
  for (const e of entries) {
    if (e.from !== 'Прокуратура' || !(e.topic || '').includes('успешно подано')) continue
    const ft = ((e.topic || '') + ' ' + (e.summary || '') + ' ' + readEntryDocFile(e))
    const nums = extractComplaintNumbers(ft)
    for (const n of nums) {
      if (!complaintNumbers[n]) {
        // Match to complaint by date
        const eDate = new Date(e.date)
        const closest = complaints
          .filter(c => { const d = new Date(c.date); const diff = (eDate - d) / 864e5; return diff >= 0 && diff <= 30 })
          .sort((a, b) => Math.abs(new Date(a.date) - eDate) - Math.abs(new Date(b.date) - eDate))
        if (closest.length) {
          complaintNumbers[n] = closest[0]
          assignDocNum(closest[0], n)
        }
      }
    }
  }

  // Link Прокуратура confirmations by ID_064R number
  for (const e of entries) {
    if (e.from !== 'Прокуратура') continue
    const ft = ((e.topic || '') + ' ' + (e.summary || '') + ' ' + readEntryDocFile(e))
    const nums = extractComplaintNumbers(ft)
    for (const n of nums) {
      const complaint = complaintNumbers[n]
      if (complaint) addLink(e, complaint, n)
    }
  }

  // Step 3: Link Прокуратура "Подтверждение" emails to complaints by date
  for (const e of entries) {
    if (e.from !== 'Прокуратура' || !(e.topic || '').includes('Подтверждение')) continue
    const candidates = complaintsByDate[e.date]
    if (candidates?.length) {
      for (const c of candidates) {
        addLink(e, c)
      }
    }
  }

  // Step 4: Scan all entries for complaint numbers and tracking numbers
  let linksCreated = 0
  for (const e of entries) {
    if (e.type === 'complaint') continue
    const ft = ((e.topic || '') + ' ' + (e.summary || '') + ' ' + readEntryDocFile(e))

    // Check for Прокуратура ID numbers
    const nums = extractComplaintNumbers(ft)
    for (const n of nums) {
      const complaint = complaintNumbers[n]
      if (complaint && addLink(e, complaint, n)) linksCreated++
    }

    // Check for FSSP tracking numbers
    if (e.from === 'ФССП России') {
      const tnMatch = e.topic?.match(/обращения №\s*(\d+)/)
      if (tnMatch) {
        const tn = tnMatch[1]
        const complaint = trackingToComplaint[tn]
        if (complaint) {
          // Already linked in step 1
        }
      }
    }

    // Fallback: "На № ... от DD.MM.YYYY" pattern
    for (const regex of [/На\s+№\s+\S+(?:\s*\(\S+\))?\s+от\s+(\d{2})\.(\d{2})\.(\d{4})/g]) {
      let m; while ((m = regex.exec(ft)) !== null) {
        const date = `${m[3]}-${m[2]}-${m[1]}`
        const tryDates = [date]
        const dt = new Date(date)
        if (!isNaN(dt.getTime())) {
          for (const off of [-1, 1]) { const a = new Date(dt); a.setDate(a.getDate() + off); tryDates.push(a.toISOString().slice(0, 10)) }
        }
        for (const d of tryDates) {
          const candidates = complaintsByDate[d]
          if (candidates?.length) {
            if (addLink(e, candidates[0])) linksCreated++
          }
        }
      }
    }

    // "зарегистрированное" pattern (±3 days)
    const regM = ft.match(/зарегистрированное\s+(?:в\s+\S+\s+)?(\d{2})\.(\d{2})\.(\d{4})/)
    if (regM) {
      const date = `${regM[3]}-${regM[2]}-${regM[1]}`
      for (const off of [-3, -2, -1, 0, 1, 2, 3]) {
        const dt = new Date(date)
        dt.setDate(dt.getDate() + off)
        const tryDate = dt.toISOString().slice(0, 10)
        const candidates = complaintsByDate[tryDate]
        if (candidates?.length) {
          if (addLink(e, candidates[0])) linksCreated++
          break
        }
      }
    }

    // Link "Сопроводительное письмо" / "Ответ на обращение" / "Служебное письмо" entries by date proximity
    // e.g. doc_num "64906/23/88821"
    if ((e.topic || '').includes('Сопроводительное') || (e.topic || '').includes('Ответ на обращение') || (e.topic || '').includes('Служебное')) {
      const eDate = new Date(e.date)
      const closest = complaints
        .filter(c => {
          const d = new Date(c.date)
          const diff = (eDate - d) / 864e5
          return diff >= 0 && diff <= 180
        })
        .sort((a, b) => {
          const diffA = (eDate - new Date(a.date)) / 864e5
          const diffB = (eDate - new Date(b.date)) / 864e5
          return diffA - diffB
        })
      if (closest.length) {
        // Only link if not already linked
        if (addLink(e, closest[0])) linksCreated++
      }
    }

    // For non-auto-notification entries from ФССП (responses, decisions), 
    // also try matching by date proximity if no other link was found
    if (e.from === 'ФССП России' && !(e.topic || '').includes('Автоматическое') && !(e.topic || '').includes('роботом')) {
      if (!e.extended?.events?.some(ev => ev.type === 'response_to_complaint')) {
        const eDate = new Date(e.date)
        const closest = complaints
          .filter(c => {
            const d = new Date(c.date)
            const diff = (eDate - d) / 864e5
            return diff >= 0 && diff <= 180
          })
          .sort((a, b) => {
            const diffA = (eDate - new Date(a.date)) / 864e5
            const diffB = (eDate - new Date(b.date)) / 864e5
            return diffA - diffB
          })
        if (closest.length) {
          if (addLink(e, closest[0])) linksCreated++
        }
      }
    }
  }

  // Step 5: Compute total unique edges for reporting
  const edgeSet = new Set()
  let totalEdges = 0
  for (const e of entries) {
    if (e.extended?.events) {
      for (const ev of e.extended.events) {
        if (ev.type === 'response_to_complaint') {
          const key = (ev.complaintId || '?') + ':' + e.id
          if (!edgeSet.has(key)) {
            edgeSet.add(key)
            totalEdges++
          }
        }
      }
    }
  }

  const complaintsWithLinks = new Set()
  for (const key of edgeSet) {
    complaintsWithLinks.add(key.split(':')[0])
  }

  return {
    complaintsWithNumbers: Object.keys(complaintNumbers).length,
    complaintsWithLinks: complaintsWithLinks.size,
    totalEdges,
    linksCreated,
  }
}

// ====== IMPORT GOVERNMENT EMAILS ======
export async function importGovernmentEmails(user, password) {
  const chronicle = await loadChronicle()
  const lastScan = chronicle.meta?.lastEmailScan || null
  const since = lastScan ? new Date(lastScan) : null

  const govEmails = await getGovernmentEmails(user, password, since)
  const created = []

  // Index complaints by date for link scanning
  const complaints = chronicle.entries.filter(e => e.type === 'complaint' && e.direction === 'outgoing')
  const complaintsByDate = {}
  for (const c of complaints) {
    const d = c.date
    if (!complaintsByDate[d]) complaintsByDate[d] = []
    complaintsByDate[d].push(c)
  }

  for (const email of govEmails) {
    const isDuplicate = chronicle.entries.some(e =>
      e.date === email.date &&
      (e.from?.toLowerCase().includes(email.from.slice(0, 20).toLowerCase()) ||
       (email.doc_num && e.doc_num === email.doc_num) ||
       (email.exec_prod && e.exec_prod === email.exec_prod))
    )
    if (isDuplicate) continue

    const id = `${email.date}_gov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const docId = `Documents/${id}.txt`
    const docDir = path.resolve(config.paths.projectRoot, 'Documents')
    const docPath = path.resolve(docDir, `${id}.txt`)

    await mkdir(docDir, { recursive: true })
    const header = `From: ${email.from}\nDate: ${email.date}\nSubject: ${email.subject || ''}\nAgency: ${email.agency}\n\n`
    const bodyText = email.combinedText || email.text || ''
    await writeFile(docPath, header + bodyText, 'utf-8')

    // LM analysis on combined email + attachment text
    const fullText = header + bodyText
    let lmResult
    try {
      lmResult = await analyzeWithLm(fullText, { date: email.date, from: email.agency || email.from })
    } catch (lmErr) {
      logger.warn('LM analysis failed for email, using fallback', { uid: email.uid, error: lmErr.message })
      lmResult = null
    }

    const summary = lmResult?.summary || (email.text || '').slice(0, 500)
    const keySentences = lmResult?.keySentences || []
    const quotes = lmResult?.quotes || []
    const violations = lmResult?.violations || []
    const senderAgency = lmResult?.senderAgency || email.agency || ''
    const lmTags = lmResult?.tags || []
    const docDate = lmResult?.documentDate || email.date

    // Scan text for links to complaints
    const events = []
    let complaint = findComplaintByDate(fullText, complaintsByDate)
    if (!complaint) complaint = findComplaintByRegistrationDate(fullText, complaintsByDate)
    if (complaint) {
      events.push({
        type: 'response_to_complaint',
        desc: `Ответ на жалобу от ${complaint.date}`,
      })
    }

    const entry = {
      id,
      date: docDate,
      type: email.type || 'response',
      direction: 'incoming',
      from: senderAgency || email.agency || email.from || 'Неизвестно',
      officer: email.officer || null,
      doc_num: email.doc_num || null,
      ref: complaint ? [complaint.id] : [],
      topic: email.subject?.slice(0, 200) || 'Импортировано из почты',
      exec_prod: email.exec_prod || null,
      amount: null,
      summary: summary.slice(0, 5000),
      tags: Array.from(new Set(['email_import', 'gov_' + (email.tier || '0'), ...lmTags])),
      doc_id: docId,
      extended: {
        agency: email.agency,
        senderEmail: email.from,
        senderAgency,
        importTier: email.tier,
        importReason: email.reason,
        keySentences,
        quotes,
        violations,
        events,
        hasAttachments: email.hasAttachments,
        attachmentNames: email.attachmentNames,
        attachmentInfo: email.attachmentInfo,
        attachmentText: email.attachmentText?.slice(0, 20000),
        imapUid: email.uid,
        imapFolder: email.folder,
      },
    }

    chronicle.entries.push(entry)
    created.push(entry)
  }

  // Relink all responses to complaints
  if (created.length) {
    await linkResponsesToComplaints(chronicle)
  }

  // Update last scan timestamp
  chronicle.meta.lastEmailScan = new Date().toISOString().slice(0, 10)
  chronicle.meta.totalEntries = chronicle.entries.length
  chronicle.meta.lastUpdated = new Date().toISOString()
  await saveChronicle(chronicle)

  return {
    found: govEmails.length,
    imported: created.length,
    lastScan: chronicle.meta.lastEmailScan,
    newEntries: created.map(e => ({ id: e.id, date: e.date, from: e.from, topic: e.topic })),
  }
}

// ====== CREDENTIAL MANAGEMENT ======
export async function getStoredCredentials() {
  const data = await loadChronicle()
  const stored = data.meta?.emailCredentials
  if (!stored?.data) return null
  try {
    const password = await decrypt(stored)
    return { user: stored.user, password }
  } catch { return null }
}

export async function setStoredCredentials(user, password) {
  const data = await loadChronicle()
  const enc = await encrypt(password)
  data.meta.emailCredentials = { ...enc, user }
  data.meta.lastUpdated = new Date().toISOString()
  await saveChronicle(data)
}

export async function clearStoredCredentials() {
  const data = await loadChronicle()
  delete data.meta.emailCredentials
  data.meta.lastUpdated = new Date().toISOString()
  await saveChronicle(data)
}

// ====== REPROCESS ATTACHMENTS FOR EXISTING ENTRIES ======
export async function reprocessAttachments(user, password) {
  if (!user || !password) throw new Error('Email credentials not configured')
  const chronicle = await loadChronicle()

  // Find entries that have imapUid/imapFolder but need attachment reprocessing
  const toReprocess = chronicle.entries.filter(e =>
    e.extended?.imapUid && e.extended?.imapFolder &&
    (!e.extended?.attachmentText || !e.extended?.attachmentInfo?.length)
  )

  if (!toReprocess.length) {
    return { reprocessed: 0, total: 0, message: 'Нет записей, требующих переобработки вложений' }
  }

  // Group by folder for efficient IMAP scanning
  const byFolder = {}
  for (const e of toReprocess) {
    const f = e.extended.imapFolder
    if (!byFolder[f]) byFolder[f] = []
    byFolder[f].push(e)
  }

  const client = new ImapFlow({
    host: IMAP_HOST, port: IMAP_PORT, secure: true,
    auth: { user, pass: password }, logger: false,
  })
  await client.connect()

  let reprocessed = 0
  try {
    for (const [folder, entries] of Object.entries(byFolder)) {
      const status = await client.mailboxOpen(folder)
      if (!status.exists) continue

      const uids = entries.map(e => e.extended.imapUid).filter(Boolean)
      if (!uids.length) continue

      const uidToEntry = {}
      for (const e of entries) {
        if (e.extended.imapUid) uidToEntry[e.extended.imapUid] = e
      }

      for await (const msg of client.fetch({ uid: uids }, { source: true })) {
        if (!msg.source) continue
        const entry = uidToEntry[msg.uid]
        if (!entry) continue

        const parsed = await simpleParser(msg.source)
        let attachmentText = ''
        const attachmentInfo = []

        if (parsed.attachments?.length) {
          for (const att of parsed.attachments) {
            const name = att.filename || 'без_имени'
            const text = await extractAttachmentText(att)
            if (text) {
              attachmentText += `\n\n=== ВЛОЖЕНИЕ: ${name} ===\n${text}`
              attachmentInfo.push({ filename: name, size: att.content?.length || 0, contentType: att.contentType })
            } else {
              attachmentInfo.push({ filename: name, size: att.content?.length || 0, contentType: att.contentType, extracted: false })
            }
          }
        }

        // Update entry extended
        if (!entry.extended) entry.extended = {}
        entry.extended.hasAttachments = !!(parsed.attachments?.length)
        entry.extended.attachmentNames = (parsed.attachments || []).map(a => a.filename).filter(Boolean)
        entry.extended.attachmentInfo = attachmentInfo
        entry.extended.attachmentText = attachmentText.slice(0, 20000)

        // Update doc file — append attachment text
        if (entry.doc_id) {
          const docPath = path.resolve(config.paths.projectRoot, entry.doc_id.replace(/\//g, path.sep))
          try {
            const existing = await readFile(docPath, 'utf-8')
            if (!existing.includes('=== ВЛОЖЕНИЕ')) {
              await writeFile(docPath, existing + '\n\n' + attachmentText, 'utf-8')
            }
          } catch {
            // File may not exist, skip
          }
        }

        reprocessed++
      }
    }
  } finally {
    await client.logout()
  }

  if (reprocessed > 0) {
    chronicle.meta.lastUpdated = new Date().toISOString()
    await saveChronicle(chronicle)
  }

  return {
    reprocessed,
    total: toReprocess.length,
    message: `Переобработано вложений: ${reprocessed} из ${toReprocess.length}`,
  }
}

// ====== OLD FUNCTIONS (keep for backward compat) ======
async function fetchEmails(user, password) {
  if (!user || !password) throw new Error('Email credentials not configured')

  const client = new ImapFlow({
    host: IMAP_HOST, port: IMAP_PORT, secure: true,
    auth: { user, pass: password }, logger: false,
  })
  await client.connect()
  const lock = await client.getMailboxLock('INBOX')
  try {
    const ids = []
    for await (const msg of client.fetch({ uid: '1:*' }, { uid: true })) { ids.push(msg.uid) }
    if (!ids.length) return []

    const emails = []
    for await (const msg of client.fetch({ uid: ids }, { source: true })) {
      if (!msg.source) continue
      const parsed = await simpleParser(msg.source)
      emails.push({
        uid: msg.uid,
        date: parsed.date ? parsed.date.toISOString().slice(0, 10) : '',
        from: parsed.from?.text || '',
        subject: parsed.subject || '',
        text: (parsed.text || parsed.html || '').slice(0, 5000),
        hasAttachments: !!(parsed.attachments?.length),
        attachmentNames: (parsed.attachments || []).map(a => a.filename).filter(Boolean),
      })
    }
    return emails
  } finally { lock.release(); await client.logout() }
}

const RELEVANT_SENDERS = [
  /фссп/i, /fssp/i, /судебн(?:ых|ые)?\s+пристав/i, /роспотреб/i, /rospotrebnadzor/i,
  /гуфссп/i, /прокуратур/i, /федер(?:альн)?\s+служб/i, /правительств/i,
  /мин(?:юст|цифр)/i, /госуслуг/i, /gosuslugi/i, /рос.?архив/i, /росреестр/i, /rosreestr/i,
  /судебн/i, /исполнит/i,
]
const IRRELEVANT_SENDERS = [/рассылка/i, /newsletter/i, /mailer-daemon/i, /postmaster/i]

function isRelevantSender(from) {
  if (!from) return false
  if (RELEVANT_SENDERS.some(r => r.test(from))) return true
  return !IRRELEVANT_SENDERS.some(r => r.test(from))
}

function classifyEmail(email) {
  const text = ((email.text || '') + ' ' + (email.html || '') + ' ' + (email.subject || '')).toLowerCase()
  const from = (email.from?.text || email.from || '').toLowerCase()
  const isGovSender = isRelevantSender(from)
  const hasResponseKw = /(?:ответ|рассмотрен|уведомля|сообща|направля|постановление)/i.test(text)
  const hasFsspKw = /(?:фссп|fssp|росп|судебн|пристав|исполнит)/i.test(text)
  let relevance = 'low'
  if (isGovSender && (hasResponseKw || hasFsspKw)) relevance = 'high'
  else if (isGovSender) relevance = 'medium'
  else if (hasResponseKw && hasFsspKw) relevance = 'medium'
  return { relevance, isGovSender }
}

export async function getEmails(user, password) {
  const emails = await fetchEmails(user, password)
  const chronicle = await loadChronicle()
  return emails.map(email => {
    const classification = classifyEmail(email)
    const duplicate = [...chronicle.entries].find(e =>
      e.date === email.date &&
      e.from?.toLowerCase().includes((email.from || '').slice(0, 20).toLowerCase()))
    return { ...email, ...classification, alreadyImported: !!duplicate, duplicateEntryId: duplicate?.id || null }
  }).sort((a, b) => b.date?.localeCompare(a.date) || 0)
}
