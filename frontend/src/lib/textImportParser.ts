import type { EntryType } from './types'

// Luhn algorithm to validate credit card numbers
function checkLuhn(value: string): boolean {
  const sanitized = value.replace(/\D/g, '')
  if (sanitized.length < 13 || sanitized.length > 19) return false

  let sum = 0
  let shouldDouble = false

  for (let i = sanitized.length - 1; i >= 0; i--) {
    let digit = parseInt(sanitized.charAt(i), 10)
    if (shouldDouble) {
      digit *= 2
      if (digit > 9) {
        digit -= 9
      }
    }
    sum += digit
    shouldDouble = !shouldDouble
  }

  return sum % 10 === 0
}

export type ParsedCandidate = {
  id: string
  entryType: EntryType
  title: string
  username: string
  password: string
  url: string
  notes: string
  cardNumber?: string
  idDocumentNumber?: string
  phone?: string
  confidence: 'high' | 'medium' | 'low'
  rawSource: string
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g

const PASSWORD_LABELS = ['contraseña', 'contrasena', 'clave', 'password', 'pass', 'pwd', 'pin']
const USER_LABELS = ['usuario', 'user', 'login', 'correo', 'email', 'mail', 'cuenta']
const URL_REGEX = /https?:\/\/[^\s,]+|(?:www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s,]*)?/g

function splitIntoBlocks(text: string): string[] {
  const candidates: string[][] = [
    text.split(/\n{2,}/),
    text.split(/\n/),
    text.split(/,(?=\s*[A-Za-zÀ-ÿ])/),
    text.split(/;/),
  ]

  function countSignals(blocks: string[]): number {
    return blocks.filter((b) => {
      const hasEmail = EMAIL_REGEX.test(b)
      EMAIL_REGEX.lastIndex = 0
      const hasLabel = [...PASSWORD_LABELS, ...USER_LABELS].some((l) => b.toLowerCase().includes(l))
      return hasEmail || hasLabel
    }).length
  }

  let best = candidates[0]
  let bestScore = countSignals(best)
  for (const c of candidates.slice(1)) {
    const score = countSignals(c)
    if (score > bestScore) {
      best = c
      bestScore = score
    }
  }
  return best.map((b) => b.trim()).filter(Boolean)
}

function extractAfterLabel(text: string, labels: string[]): { value: string; rest: string } | null {
  const lower = text.toLowerCase()
  for (const label of labels) {
    let searchFrom = 0
    while (searchFrom < lower.length) {
      const idx = lower.indexOf(label, searchFrom)
      if (idx === -1) break
      searchFrom = idx + label.length
      // Must start on a word boundary
      if (idx > 0 && /[a-zA-Z0-9À-ÿ]/.test(text[idx - 1])) continue
      const afterLabelStart = idx + label.length
      if (afterLabelStart < text.length && /[a-zA-Z0-9À-ÿ]/.test(text[afterLabelStart])) continue

      const afterSlice = text.slice(afterLabelStart)
      const hasExplicitSep = /^\s*[:=]/.test(afterSlice)
      let start = afterLabelStart
      while (start < text.length && /[\s:=-]/.test(text[start])) start++
      let end = start
      if (hasExplicitSep) {
        while (
          end < text.length &&
          !/[,;\n|]/.test(text[end]) &&
          !labels.some((l) => text.toLowerCase().startsWith(l, end))
        ) {
          end++
        }
      } else {
        // Without explicit ":" or "=", only consume a single credential token (not prose sentences like "clave en la pegatina")
        while (end < text.length && !/[\s,;\n|]/.test(text[end])) end++
        const nextChar = text[end]
        const candidateWord = text.slice(start, end).toLowerCase()
        if (
          !candidateWord ||
          ['de', 'del', 'en', 'la', 'el', 'los', 'las', 'para', 'por', 'con', 'sin', 'y', 'o', 'es'].includes(candidateWord) ||
          (nextChar === ' ' && /[a-zA-ZÀ-ÿ]/.test(text.slice(end + 1, end + 4)))
        ) {
          continue
        }
      }
      const value = text.slice(start, end).trim()
      if (!value) continue
      const rest = (text.slice(0, idx) + ' ' + text.slice(end)).trim()
      return { value, rest }
    }
  }
  return null
}

export function parseFreeTextEntries(rawText: string): ParsedCandidate[] {
  const blocks = splitIntoBlocks(rawText)
  const results: ParsedCandidate[] = []

  for (const block of blocks) {
    if (block.length < 3) continue

    let working = block.trim()
    let confidence: 'high' | 'medium' | 'low' = 'low'
    let entryType: EntryType = 'login'
    let title = ''
    let username = ''
    let password = ''
    let url = ''
    let notes = ''
    let cardNumber: string | undefined
    let idDocumentNumber: string | undefined
    let phone: string | undefined

    // 0. Fast-path for explicit pipe-separated credential lines: "Title | user | pass | url"
    if (working.includes('|')) {
      const parts = working.split('|').map((p) => p.trim()).filter(Boolean)
      if (parts.length >= 3) {
        const urlIdx = parts.findIndex((p) => /^https?:\/\//i.test(p))
        if (urlIdx >= 0) {
          url = parts.splice(urlIdx, 1)[0]
        }
        const emailIdx = parts.findIndex((p) => EMAIL_REGEX.test(p))
        EMAIL_REGEX.lastIndex = 0
        if (emailIdx >= 0 && parts.length >= 2) {
          username = parts[emailIdx]
          password = parts[emailIdx + 1] || ''
          title = (emailIdx > 0 ? parts[0] : username.split('@')[0]) || 'Credencial importada'
          results.push({
            id: crypto.randomUUID(),
            entryType: 'login',
            title,
            username,
            password,
            url,
            notes: '',
            confidence: 'high',
            rawSource: block,
          })
          continue
        }
      }
    }

    // 1. Try to extract email BEFORE URL (emails contain @domain.tld which matches URL_REGEX)
    const emailMatch = working.match(EMAIL_REGEX)
    if (emailMatch) {
      username = emailMatch[0]
      working = working.replace(username, ' ').trim()
      confidence = 'high'
    }

    // 2. Try to extract URL
    const urlMatch = working.match(URL_REGEX)
    if (urlMatch) {
      url = urlMatch[0]
      working = working.replace(url, ' ').trim()
    }

    // 3. Try to extract password by standard labels
    const pwResult = extractAfterLabel(working, PASSWORD_LABELS)
    if (pwResult) {
      password = pwResult.value
      working = pwResult.rest.trim()
      if (confidence !== 'high') confidence = 'medium'
    }

    // 4. Try to extract username by standard labels (if email wasn't found)
    if (!username) {
      const userResult = extractAfterLabel(working, USER_LABELS)
      if (userResult) {
        username = userResult.value
        working = userResult.rest.trim()
        if (confidence === 'low') confidence = 'medium'
      }
    }

    // 5. If we have a username, password, or url -> strict login entry
    if (username || password || url) {
      entryType = 'login'
      title = working
        .replace(new RegExp(`\\b(${[...PASSWORD_LABELS, ...USER_LABELS].join('|')})\\b`, 'gi'), '')
        .replace(/[:=-]/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()

      if (!title) {
        title = username ? (username.includes('@') ? username.split('@')[0] : username) : 'Credencial importada'
      }
      title = title.charAt(0).toUpperCase() + title.slice(1)
    } else {
      // No login credentials found: classify strictly as card, identity, contact, or note (NEVER put notes/cards into password!)
      const separatorMatch = working.match(/[:=]|\s+-\s+/)
      if (separatorMatch) {
        const index = separatorMatch.index!
        const sepLen = separatorMatch[0].length
        const left = working.substring(0, index).trim()
        const right = working.substring(index + sepLen).trim()

        if (left && right) {
          title = left.charAt(0).toUpperCase() + left.slice(1)

          const hasCard = checkLuhn(right.replace(/[\s-]/g, ''))
          const dniMatch = right.match(/\b([XYZ]?\d{7,8}[A-Z])\b/i)
          const phoneMatch = right.match(/\b(?:\+\d{1,3}[-.\s]?)?[6789]\d{2}[-.\s]?\d{3}[-.\s]?\d{3,4}\b/)

          if (hasCard) {
            entryType = 'card'
            cardNumber = right
            confidence = 'high'
          } else if (dniMatch) {
            entryType = 'identity'
            idDocumentNumber = dniMatch[1].toUpperCase()
            confidence = 'high'
          } else if (phoneMatch) {
            entryType = 'contact'
            phone = phoneMatch[0]
            confidence = 'high'
          } else {
            entryType = 'note'
            notes = right
            confidence = 'medium'
          }
        }
      } else {
        const hasCard = checkLuhn(working.replace(/[\s-]/g, ''))
        const dniMatch = working.match(/\b([XYZ]?\d{7,8}[A-Z])\b/i)
        const phoneMatch = working.match(/\b(?:\+\d{1,3}[-.\s]?)?[6789]\d{2}[-.\s]?\d{3}[-.\s]?\d{3,4}\b/)

        if (hasCard) {
          entryType = 'card'
          title = 'Tarjeta'
          cardNumber = working
          confidence = 'high'
        } else if (dniMatch) {
          entryType = 'identity'
          title = 'Identidad DNI'
          idDocumentNumber = dniMatch[1].toUpperCase()
          confidence = 'high'
        } else if (phoneMatch) {
          entryType = 'contact'
          title = 'Teléfono'
          phone = phoneMatch[0]
          confidence = 'high'
        } else {
          // Plain text block -> strict secure note (never login/password!)
          entryType = 'note'
          title = working.length > 36 ? working.substring(0, 36) + '...' : working
          notes = working
          confidence = 'low'
        }
      }
    }

    if (!title && !username && !password && !url && !notes && !cardNumber && !idDocumentNumber && !phone) continue

    results.push({
      id: crypto.randomUUID(),
      entryType,
      title,
      username,
      password,
      url,
      notes,
      cardNumber,
      idDocumentNumber,
      phone,
      confidence,
      rawSource: block,
    })
  }

  return results
}
