# FatherGuard — FSSP Auto

Автоматизированная система обработки переписки с ФССП России, анализа нарушений и генерации жалоб с помощью локальной LLM (LM Studio). Включает автоматический поиск, отбор и импорт писем от госорганов из почты Mail.ru.

---

## Быстрый старт

```bash
cd fssp-auto/backend && npm run dev   # Express :3001
cd fssp-auto/frontend && npm run dev   # Vite :5173 (прокси /api -> :3001)
```

LM Studio должен быть запущен на `http://localhost:1234` с моделью `ornith-1.0-9b` (или другой).

---

## Архитектура

### Бэкенд (`backend/src/`)

| Файл | Назначение |
|------|-----------|
| `index.js` | Express entry point, монтирует все роуты |
| `config.js` | Конфиг из `.env` — порт, LM URL, пути |
| `routes/documents.js` | `POST /upload` (ZIP/TXT/PDF), `POST /parse` (текст) |
| `routes/chronicle.js` | CRUD записей летописи + статистика + граф связей |
| `routes/analysis.js` | Анализ нарушений через LM |
| `routes/complaints.js` | Генерация жалоб через LM |
| `routes/backups.js` | Управление бекапами файлов |
| `routes/emails.js` | IMAP-подключение, поиск госписем, импорт, репроцессинг вложений |
| `services/unpacker.js` | Распаковка ZIP ФССП, парсинг XML/HTML, LM-анализ |
| `services/lmClient.js` | HTTP-клиент к LM Studio API |
| `services/chronicleStore.js` | In-memory кэш + чтение/запись Chronicle.json |
| `services/extractor.js` | Regex-извлечение метаданных (fallback) |
| `services/complaintGenerator.js` | Генерация жалоб + анализ нарушений через LM |
| `services/promptBuilder.js` | Сборка system prompt из референсных файлов |
| `services/validator.js` | Zod-схемы + middleware валидации |
| `services/backupService.js` | Бекапы ключевых файлов (до 50 копий) |
| `services/parser.js` | Чтение TXT/PDF |
| `services/logger.js` | Winston логгер |
| **`services/emailService.js`** | IMAP-клиент, детекция госорганов (2 уровня), импорт, извлечение текста вложений (PDF/DOCX/HTML/TXT), перелинковка жалоб, репроцессинг |
| **`services/crypto.js`** | AES-256-GCM шифрование пароля почты |

### Фронтенд (`frontend/src/`)

| Файл | Назначение |
|------|-----------|
| `App.vue` | Корневой layout: навбар, router-view, BottomNav, тосты |
| `main.js` | Bootstrap Vue + Pinia + Router |
| `api.js` | Axios-клиент (все endpoint'ы) |
| `style.css` | Catppuccin Mocha тёмная тема |
| `router/index.js` | 9 роутов |
| `stores/chronicle.js` | Pinia store для летописи |
| `stores/violations.js` | Pinia store для нарушений |
| `stores/complaints.js` | Pinia store для жалоб |
| `components/BottomNav.vue` | Мобильная нижняя навигация |
| `views/DashboardView.vue` | Главная: статистика + последние записи |
| `views/ChronicleView.vue` | Летопись с фильтрацией и поиском |
| `views/ChronicleDetailView.vue` | Детальная карточка события |
| `views/DocumentView.vue` | Загрузка документов (ZIP/TXT/PDF/paste) |
| `views/ViolationsView.vue` | Список нарушений от LM |
| `views/ComplaintView.vue` | Генерация жалобы |
| `views/BackupView.vue` | Управление бекапами |
| `views/SettingsView.vue` | Информация о заявителе, статус LM, настройки почты |
| `views/InsightsView.vue` | Граф связей жалоба→ответ (SVG-визуализация) |
| **`views/EmailView.vue`** | Поиск и импорт писем от госорганов |

---

## ⭐ Ключевая функция: поиск писем от госорганов (`emailService.js`)

### Принцип работы

Двухуровневая детекция — **без ключевых слов в содержании**, только по домену отправителя и имени:

**Tier 1 — Белый список доменов (100% точность):**
```
*.fssprus.ru, *.fssp.gov.ru          — ФССП
*.genproc.gov.ru, *.procspb.ru       — Прокуратура
*.rospotrebnadzor.ru                 — Роспотребнадзор
*.sudrf.ru, *.sarmirsud.ru           — Суды
*.gosuslugi.ru, gu.spb.ru            — Госуслуги
*.minjust.ru                         — МинЮст
*.nalog.ru                           — ФНС
*.rosreestr.ru                       — Росреестр
*.cbr.ru                             — ЦБ
*.rkn.gov.ru                         — Роскомнадзор
*.gov.ru                             — все госорганы (общий)
```

**Tier 2 — Имя отправителя (если домен не в коммерческой базе):**
Проверка отправителя на паттерны: `фссп`, `прокуратур`, `министерств`, `мин(юст|фин|цифр)`,
`федеральн(ая|ой) служб`, `судебн(ый|ая) пристав`, `департамент организации и контроля`,
`госуслуг`, `росреестр`, `правительств`, `администраци(я|и) (президент|города|област...)`.

**Коммерческие домены заблокированы** — если домен в списке коммерческих (avito.ru, ozon.ru, ~300 записей), Tier 2 не применяется.

### Процесс импорта

1. Сканируются **все папки почтового ящика** (кроме Спам, Корзина, Черновики, Отправленные)
2. Для каждого письма: `client.fetch({uid: ids}, {source: true})` — возвращает raw source
3. Парсинг через `mailparser` (from, subject, date, text, attachments)
4. `isGovernmentEmail()` — проверка по Tier 1 → Tier 2
5. `isAlimonyRelevance()` — фильтр: только `ALWAYS_RELEVANT_AGENCIES` (ФССП России, Прокуратура, Суд, МинЮст России)
6. `extractAttachmentText()` — извлечение текста из вложений (PDF → pdf-parse, DOCX → mammoth, HTML → strip, TXT/CSV, .doc, .xlsx, .rtf, .odt, .eml). Кодировка: utf-8 → windows-1251 fallback
7. `extractStructuredData()` — извлечение agency, doc_num, exec_prod, officer, type
8. Проверка дубликатов: по дате+отправителю, doc_num, exec_prod
9. LM-анализ (`analyzeWithLm`) на объединённом тексте (тело + вложения)
10. Сохранение: полный текст → `Documents/{id}.txt`, запись → Chronicle.json (с `extended.attachmentInfo`, `extended.attachmentText`, `imapUid`, `imapFolder`)

### API эндпоинты

| Метод | Endpoint | Описание |
|-------|----------|---------|
| `GET` | `/api/emails/credentials` | Статус настройки почты |
| `PUT` | `/api/emails/credentials` | Сохранить логин/пароль (шифруется) |
| `DELETE` | `/api/emails/credentials` | Удалить учётные данные |
| `GET` | `/api/emails/gov` | Найти все письма от госорганов |
| `POST` | `/api/emails/gov/import` | Импортировать все найденные госписьма |
| `POST` | `/api/emails/gov/reprocess-attachments` | Переобработать вложения у существующих записей (по uid/folder) |
| `GET` | `/api/emails/dump` | Скачать все письма в `email_dump/` |
| `GET` | `/api/emails/` | (legacy) Все письма с устаревшей классификацией |
| `GET` | `/api/chronicle/graph` | Граф связей жалоба→ответ (SVG-данные) |
| `POST` | `/api/chronicle/relink` | Перезапустить полное перелинковывание жалоб |
| `POST` | `/api/chronicle/cleanup-email-imports` | Удалить нерелевантные импорты из почты |

### Результаты (июль 2026)

| Папка | Всего писем |
|-------|------------|
| INBOX | 2971 |
| ФССП | 110 |
| Госуслуги | ~1054 |
| Налоговая | ~16 |
| **Всего в дампе** | **~4887** |
| **Найдено госписем** | **~1352** |
| **В Chronicle (после чистки)** | **~249 (только ФССП/Прокуратура/Суд/МинЮст)** |
| **Уникальных связей жалоба→ответ** | **103** |
| **Жалоб с ответом** | **15 из 18** |

### Безопасность

- Пароль от почты шифруется AES-256-GCM
- Ключ хранится в `encryption.key` рядом с Chronicle.json
- Зашифрованные данные — в `Chronicle.json.meta.emailCredentials`
- Пароль никогда не хранится в .env, config.js или открытом тексте

---

## Модель данных — запись летописи

```json
{
  "id": "uuid",
  "date": "YYYY-MM-DD",
  "type": "response|cover_letter|complaint|payment|decision|execution_action|other",
  "direction": "incoming|outgoing",
  "from": "Название ведомства или отправитель",
  "officer": "ФИО пристава или null",
  "doc_num": "номер документа или null",
  "ref": ["id_другой_записи"],
  "topic": "тема",
  "exec_prod": "номер ИП или null",
  "amount": число или null,
  "summary": "краткая суть (до 5000 символов)",
  "tags": ["тег1", "тег2", "email_import", "gov_1"],
  "doc_id": "id связанного документа или null",
  "extended": {
    "quotes": ["дословные предложения"],
    "keySentences": ["то же что quotes"],
    "violations": ["описание нарушений"],
    "senderAgency": "ведомство-отправитель",
    "agency": "определённое ведомство (ФССП России, Прокуратура...)",
    "senderEmail": "email отправителя",
    "importTier": 1,
    "importReason": "domain:r64.fssprus.ru",
    "events": [{"type": "response_to_complaint", "desc": "...", "complaintId": "id_жалобы"}],
    "hasAttachments": true/false,
    "attachmentNames": ["file1.pdf"],
    "attachmentInfo": [{"filename": "file.pdf", "size": 12345, "contentType": "application/pdf"}],
    "attachmentText": "текст из вложений (до 20000 символов)",
    "imapUid": 12345,
    "imapFolder": "INBOX"
  }
}
```

Данные хранятся в файле `Chronicle.json` (путь из `.env`), который также содержит `meta` (версия, статистика) и `applicant`.

---

## LM Studio

- **API**: OpenAI-совместимый (`/v1/chat/completions`)
- **Адрес по умолчанию**: `http://localhost:1234`
- **Модель по умолчанию**: `ornith-1.0-9b`
- **Timeout**: 15 секунд
- **Где используется**:
  1. `unpacker.js` — анализ ZIP-архивов (summary, keySentences, violations, documentDate, senderAgency)
  2. `complaintGenerator.js` — генерация жалоб
  3. `complaintGenerator.js` — анализ нарушений в хронике

### Промпт для анализа документа (в `unpacker.js`):
- Роль: `Ты — юрист, защищающий права отца-плательщика алиментов`
- На вход: до 15 000 символов текста документа
- На выход: JSON с полями `summary`, `keySentences`, `quotes`, `violations`, `documentDate`, `senderAgency`
- Температура: 0.2, maxTokens: 4096
- Fallback: `extractSummary` + `extractQuotesFromHtml` (регулярки)

---

## Потоки данных

### ZIP-архив (основной):
```
ZIP -> AdmZip -> XML (parseMetadata) + HTML (extractHtmlText)
   -> analyzeWithLm -> parsed result -> chronicle entry
```

### Ручной ввод текста / TXT / PDF:
```
File/text -> parser.js (TXT/PDF) -> extractor.js (regex)
   -> frontend preview -> confirm -> chronicle entry
```

### Импорт из почты (новый):
```
IMAP (все папки) -> client.fetch({uid:ids}, {source: true})
   -> mailparser -> isGovernmentEmail() [Tier 1 → Tier 2]
   -> isAlimonyRelevant() [только ФССП/Прокуратура/Суд/МинЮст]
   -> extractAttachmentText() (PDF/DOCX/HTML/TXT/.doc/.xlsx/.eml)
   -> combineText = body + attachmentText
   -> extractComplaintNumbers() + findComplaintByDate()
   -> analyzeWithLm(combinedText) -> summary, keySentences, violations
   -> dedup -> save combinedText to Documents/{id}.txt
   -> save entry to Chronicle.json (extended: attachmentInfo, imapUid, imapFolder)
   -> linkResponsesToComplaints() — перелинковка всех записей
```

### Граф связей жалоба→ответ:
```
Chronicle entries -> extended.events[].type === "response_to_complaint"
   + readDocText() поиск "На № ... от ДД.ММ.ГГГГ" и "зарегистрированное ... ДД.ММ.ГГГГ"
   -> edges (source: complaint, target: response)
   -> SVG timeline (InsightsView.vue)
```

---

## Текущее состояние Chronicle.json

- **Всего записей**: ~249 (после чистки нерелевантных)
- **Типы**: response, cover_letter, complaint, decision, payment, execution_action
- **Из них из почты**: ~179 (ФССП 125, Прокуратура 37, Суд 13, МинЮст 4) + ~70 ручных записей
- **Уникальных связей жалоба→ответ**: 103 (15 из 18 жалоб имеют ответ)
- **lastEmailScan**: ISO-дата последнего сканирования почты
- **Мета**: версия, статистика по годам, applicant, emailCredentials (зашифрованы), lastEmailScan

---

## Важные особенности

1. **Тёмная тема** — Catppuccin Mocha, CSS-переменные в `style.css`
2. **Мобильная навигация** — BottomNav.vue с авто-скрытием при скролле вниз (только на `max-width: 768px`)
3. **Дедупликация файлов** — в DocumentView.vue: проверка по имени файла
4. **Ретраи API** — `retryApi` composable: 3 попытки с экспоненциальной задержкой
5. **Бекапы** — backupService создаёт копии перед записью Chronicle.json, хранит до 50 версий
6. **Ссылочные файлы** — `Prompt.txt`, `Ключевые_факты.md`, статьи законов — читаются с диска и используются в system prompt для генерации жалоб
7. **IMAP вместо fetchOne** — `client.fetch({uid: ids}, {source: true})` обязателен, `fetchOne()` не возвращает source в imapflow
8. **Шифрование пароля** — AES-256-GCM, ключ в `encryption.key`, данные в `Chronicle.json.meta.emailCredentials`
9. **Домен ФССП** — `*.fssprus.ru` (НЕ `*.fssp.gov.ru` — тоже существует, но реже). Оба в белом списке.
10. **Извлечение вложений** — PDF (pdf-parse), DOCX (mammoth), HTML/SHTML (strip), TXT/CSV, .doc/.xlsx/.eml/.rtf/.odt (текстовое чтение). Кодировка: utf-8 → windows-1251 fallback через `tryDecode()`
11. **Репроцессинг вложений** — для записей с `imapUid`/`imapFolder` можно повторно извлечь текст вложений через `POST /emails/gov/reprocess-attachments`; кнопка «Переобработать вложения» на странице Почты
12. **Перелинковка жалоб** — `linkResponsesToComplaints()` ищет связи через FSSP tracking numbers (±3/14 дней), Прокуратура ID_064R номера, «На № ... от ДД.ММ.ГГГГ» (±1 день), «зарегистрированное» (±3 дня), response-документы (180 дней)

---

## Разработка

- `backend/` — type: module, все импорты ES (`import/export`)
- `frontend/` — Vue 3 + Composition API, Pinia, Vue Router
- Сборка: `npm run build` в `frontend/`, результат в `dist/`
- Прокси Vite: `/api` -> `http://localhost:3001`
- Править emailService.js с осторожностью: `COMMERCIAL_DOMAINS` (~300 записей) — критичен для точности Tier 2
