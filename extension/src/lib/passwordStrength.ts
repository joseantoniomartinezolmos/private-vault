export type StrengthLevel = 'weak' | 'fair' | 'good' | 'strong'

export type StrengthResult = {
  level: StrengthLevel
  score: number
  label: string
  hints: string[]
  crackTimeDisplay: string
}

export function evaluateMasterPassword(password: string): StrengthResult {
  if (!password) {
    return { level: 'weak', score: 0, label: 'Débil', hints: ['Introduce una contraseña'], crackTimeDisplay: '' }
  }
  const hints: string[] = []
  let score = 0

  if (password.length >= 8) score += 2
  else hints.push('Usa una contraseña de al menos 8 caracteres')

  if (password.length >= 12) score += 1
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1
  else hints.push('Combina mayúsculas y minúsculas')

  if (/\d/.test(password)) score += 1
  else hints.push('Incluye números')

  if (/[^a-zA-Z0-9]/.test(password)) score += 1
  else hints.push('Incluye símbolos')

  const common = ['password', '123456', 'qwerty', 'private', 'vault']
  if (common.some((w) => password.toLowerCase().includes(w))) {
    score = Math.max(0, score - 2)
    hints.push('Evita palabras comunes')
  }

  let level: StrengthLevel = 'weak'
  let label = 'Débil'
  if (score >= 6) {
    level = 'strong'
    label = 'Fuerte'
  } else if (score >= 4) {
    level = 'good'
    label = 'Buena'
  } else if (score >= 2) {
    level = 'fair'
    label = 'Aceptable'
  }

  return { level, score, label, hints, crackTimeDisplay: '' }
}

export function isPasswordAcceptable(password: string, _register: boolean): boolean {
  return password.length >= 1
}
