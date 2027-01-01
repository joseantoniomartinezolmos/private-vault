export type GeneratorOptions = {
  length: number
  uppercase: boolean
  lowercase: boolean
  numbers: boolean
  symbols: boolean
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const DIGITS = '0123456789'
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?'

export function generatePassword(opts: GeneratorOptions): string {
  let pool = ''
  const required: string[] = []

  if (opts.uppercase) {
    pool += UPPER
    required.push(pick(UPPER))
  }
  if (opts.lowercase) {
    pool += LOWER
    required.push(pick(LOWER))
  }
  if (opts.numbers) {
    pool += DIGITS
    required.push(pick(DIGITS))
  }
  if (opts.symbols) {
    pool += SYMBOLS
    required.push(pick(SYMBOLS))
  }
  if (!pool) pool = LOWER + DIGITS

  const len = Math.max(opts.length, required.length)
  const arr = new Uint32Array(len - required.length)
  crypto.getRandomValues(arr)
  const rest = Array.from(arr, (n) => pool[n % pool.length]).join('')
  const combined = (required.join('') + rest).split('')
  shuffle(combined)
  return combined.join('')
}

function pick(chars: string): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]!
  return chars[n % chars.length]!
}

function shuffle<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1)
    ;[items[i], items[j]] = [items[j]!, items[i]!]
  }
}
