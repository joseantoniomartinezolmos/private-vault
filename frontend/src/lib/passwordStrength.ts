type CheckerLike = {
  check: (pw: string) => {
    score: number
    feedback: { warning?: string | null; suggestions: string[] }
    crackTimes: { offlineSlowHashingXPerSecond: { display: string } }
  }
}

let loadedChecker: CheckerLike | null = null
let loadingPromise: Promise<void> | null = null
const readyListeners = new Set<() => void>()

export function isPasswordStrengthReady(): boolean {
  return loadedChecker !== null
}

export function subscribePasswordStrengthReady(listener: () => void): () => void {
  if (loadedChecker) {
    listener()
    return () => {}
  }
  readyListeners.add(listener)
  void preloadPasswordStrength()
  return () => {
    readyListeners.delete(listener)
  }
}

export function preloadPasswordStrength(): Promise<void> {
  if (loadedChecker) return Promise.resolve()
  if (loadingPromise) return loadingPromise
  loadingPromise = Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-es-es'),
    import('@zxcvbn-ts/language-en'),
  ])
    .then(([coreMod, commonPkg, esPkg, enPkg]) => {
      loadedChecker = new coreMod.ZxcvbnFactory({
        dictionary: {
          ...commonPkg.dictionary,
          ...esPkg.dictionary,
          ...enPkg.dictionary,
        },
        graphs: commonPkg.adjacencyGraphs,
        translations: esPkg.translations,
      })
      // Invalidate heuristic-only cache entries once zxcvbn is ready
      strengthCache.clear()
      for (const cb of readyListeners) {
        try {
          cb()
        } catch {
          // ignore listener errors
        }
      }
      readyListeners.clear()
    })
    .catch(() => {
      loadingPromise = null
    })
  return loadingPromise
}

export type StrengthLevel = 'weak' | 'fair' | 'good' | 'strong'

export type StrengthResult = {
  level: StrengthLevel
  score: number
  label: string
  hints: string[]
  crackTimeDisplay: string
}

const LEVEL_MAP: Record<number, { level: StrengthLevel; label: string }> = {
  0: { level: 'weak', label: 'Débil' },
  1: { level: 'weak', label: 'Débil' },
  2: { level: 'fair', label: 'Aceptable' },
  3: { level: 'good', label: 'Buena' },
  4: { level: 'strong', label: 'Fuerte' },
}

export function evaluateMasterPasswordHeuristic(password: string): StrengthResult {
  const hints: string[] = []
  let rawScore = 0

  if (password.length >= 10) rawScore += 2
  else if (password.length >= 8) rawScore += 1
  else hints.push('Usa una contraseña de al menos 10 caracteres')

  if (password.length >= 14) rawScore += 1
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) rawScore += 1
  else hints.push('Combina mayúsculas y minúsculas')

  if (/\d/.test(password)) rawScore += 1
  else hints.push('Incluye números')

  if (/[^a-zA-Z0-9]/.test(password)) rawScore += 1
  else hints.push('Incluye símbolos')

  const common = ['password', '123456', 'qwerty', 'private', 'vault', 'contraseña']
  if (common.some((w) => password.toLowerCase().includes(w))) {
    rawScore = Math.max(0, rawScore - 2)
    hints.push('Evita palabras o secuencias comunes')
  }

  let score = 0
  if (rawScore >= 6) score = 4
  else if (rawScore >= 4) score = 3
  else if (rawScore >= 3) score = 2
  else if (rawScore >= 1) score = 1

  const { level, label } = LEVEL_MAP[score] ?? LEVEL_MAP[0]
  return { level, score, label, hints, crackTimeDisplay: '' }
}

const strengthCache = new Map<string, StrengthResult>()
const MAX_STRENGTH_CACHE = 1500

export function clearStrengthCache(): void {
  strengthCache.clear()
}

export function releasePasswordStrengthEngine(): void {
  strengthCache.clear()
  loadedChecker = null
  loadingPromise = null
}

export function evaluateMasterPassword(password: string): StrengthResult {
  if (!password) {
    return { level: 'weak', score: 0, label: 'Débil', hints: ['Introduce una contraseña'], crackTimeDisplay: '' }
  }

  const cached = strengthCache.get(password)
  if (cached) return cached

  let res: StrengthResult
  if (loadedChecker) {
    const result = loadedChecker.check(password)
    const { level, label } = LEVEL_MAP[result.score] ?? LEVEL_MAP[0]
    const hints: string[] = []
    if (result.feedback.warning) hints.push(result.feedback.warning)
    hints.push(...result.feedback.suggestions)
    res = {
      level,
      score: result.score,
      label,
      hints,
      crackTimeDisplay: result.crackTimes.offlineSlowHashingXPerSecond.display,
    }
  } else {
    void preloadPasswordStrength()
    res = evaluateMasterPasswordHeuristic(password)
  }

  if (strengthCache.size >= MAX_STRENGTH_CACHE) {
    const firstKey = strengthCache.keys().next().value
    if (firstKey !== undefined) strengthCache.delete(firstKey)
  }
  strengthCache.set(password, res)
  return res
}

export function isPasswordAcceptable(password: string, register: boolean): boolean {
  if (!register) return password.length >= 1
  if (password.length < 10) return false
  return evaluateMasterPassword(password).score >= 2
}
