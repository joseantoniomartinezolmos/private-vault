declare const chrome: any

function setNativeInputValue(el: HTMLInputElement, val: string): void {
  const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
  if (proto && typeof proto.set === 'function') {
    proto.set.call(el, val)
  } else {
    el.value = val
  }
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function isVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false
  }
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

function findCredentialInputs(root: ParentNode = document): {
  userInput: HTMLInputElement | null
  passwordInput: HTMLInputElement | null
} {
  const passwordInputs = Array.from(
    root.querySelectorAll<HTMLInputElement>('input[type="password"]:not([disabled])'),
  ).filter(isVisible)

  const passwordInput = passwordInputs[0] ?? null
  const scope: ParentNode = passwordInput?.form ?? root

  const textInputs = Array.from(
    scope.querySelectorAll<HTMLInputElement>(
      'input:not([disabled]):not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"])',
    ),
  ).filter((el) => {
    if (!isVisible(el)) return false
    const t = (el.type || 'text').toLowerCase()
    if (t === 'email' || t === 'text' || t === 'tel') return true
    const ac = (el.autocomplete || '').toLowerCase()
    const nm = `${el.name} ${el.id}`.toLowerCase()
    return ac.includes('user') || ac.includes('email') || /user|email|login|account|correo/.test(nm)
  })

  const userInput =
    textInputs.find((el) => {
      const t = (el.type || '').toLowerCase()
      const ac = (el.autocomplete || '').toLowerCase()
      return t === 'email' || ac.includes('username') || ac.includes('email')
    }) ??
    textInputs[textInputs.length - 1] ??
    textInputs[0] ??
    null

  return { userInput, passwordInput }
}

if (!(window as any).__pvContentListenerAttached) {
  ;(window as any).__pvContentListenerAttached = true

  chrome?.runtime?.onMessage?.addListener?.(
    (msg: any, _sender: any, sendResponse: (res: any) => void) => {
      if (msg?.type !== 'PV_FILL_CREDENTIALS') return false
      const { userInput, passwordInput } = findCredentialInputs(document)
      let filled = false
      if (userInput && msg.username) {
        setNativeInputValue(userInput, String(msg.username))
        filled = true
      }
      if (passwordInput && msg.password) {
        setNativeInputValue(passwordInput, String(msg.password))
        filled = true
      }
      sendResponse({ ok: true, filled })
      return true
    },
  )

  document.addEventListener(
    'submit',
    (e) => {
      const form = e.target as HTMLFormElement | null
      if (!form) return
      const { userInput, passwordInput } = findCredentialInputs(form)
      if (!passwordInput || !passwordInput.value) return
      try {
        chrome?.runtime?.sendMessage?.({
          type: 'PV_CAPTURE_SUBMIT',
          url: window.location.href,
          username: userInput?.value || '',
          password: passwordInput.value,
        })
      } catch {
        /* ignore if extension context invalidated */
      }
    },
    true,
  )
}

export {}
