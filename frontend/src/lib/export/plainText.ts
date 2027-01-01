import type { VaultEntry } from '../types'

/** Formato completo en texto plano estructurado y legible (.txt). */
export function vaultEntriesToFormattedText(entries: VaultEntry[], username: string): string {
  const date = new Date().toLocaleDateString()
  let text = `======================================================================
                     PRIVATE VAULT - EXPORTACIÓN
              Usuario: ${username} | Fecha: ${date}
              Entradas totales: ${entries.length}
======================================================================

`

  entries.forEach((e, index) => {
    const type = e.entryType || 'login'
    let typeLabel = 'LOGIN / CREDENCIAL'
    if (type === 'note') typeLabel = 'NOTA SEGURA'
    if (type === 'card') typeLabel = 'TARJETA DE CRÉDITO/DÉBITO'
    if (type === 'identity') typeLabel = 'IDENTIDAD'
    if (type === 'contact') typeLabel = 'CONTACTO'
    if (type === 'wifi') typeLabel = 'RED WIFI'

    text += `----------------------------------------------------------------------
${index + 1}. [${typeLabel}] ${e.title || 'Sin título'}
----------------------------------------------------------------------
`

    if (e.category) text += `Categoría:        ${e.category}\n`
    if (e.favorite) text += `Favorito:         Sí\n`
    if (e.createdAt) text += `Creado el:        ${new Date(e.createdAt).toLocaleString()}\n`
    if (e.updatedAt) text += `Actualizado el:   ${new Date(e.updatedAt).toLocaleString()}\n`

    if (type === 'login') {
      if (e.username) text += `Usuario/Email:    ${e.username}\n`
      if (e.password) text += `Contraseña:       ${e.password}\n`
      if (e.totpSecret) text += `Clave 2FA (TOTP): ${e.totpSecret}\n`
      if (e.url) text += `Sitio Web:        ${e.url}\n`
      if (e.urls && e.urls.length > 0) {
        text += `URLs secundarias: ${e.urls.join(', ')}\n`
      }
    } else if (type === 'card') {
      if (e.cardholderName) text += `Titular:          ${e.cardholderName}\n`
      if (e.cardNumber) text += `Número Tarjeta:   ${e.cardNumber}\n`
      const cardExp = e.cardExpiry || ((e.cardExpiryMonth || e.cardExpiryYear) ? `${e.cardExpiryMonth || ''}/${e.cardExpiryYear || ''}` : '')
      if (cardExp) text += `Vencimiento:      ${cardExp}\n`
      if (e.cardCvv) text += `CVV:              ${e.cardCvv}\n`
      if (e.cardPin) text += `PIN:              ${e.cardPin}\n`
      if (e.cardZipCode) text += `Código Postal:    ${e.cardZipCode}\n`
      if (e.cardBrand) text += `Marca/Emisor:     ${e.cardBrand}\n`
    } else if (type === 'identity') {
      if (e.fullName) text += `Nombre Completo:  ${e.fullName}\n`
      if (e.idDocumentType) text += `Tipo Documento:   ${e.idDocumentType}\n`
      if (e.idDocumentNumber) text += `Nº Documento:     ${e.idDocumentNumber}\n`
      if (e.dateOfBirth) text += `F. Nacimiento:    ${e.dateOfBirth}\n`
      if (e.nationality) text += `Nacionalidad:     ${e.nationality}\n`
      if (e.phone) text += `Teléfono:         ${e.phone}\n`
      const fullIdAddress = [e.address1 || e.address, e.address2, e.city, e.stateProvince, e.zipCode, e.countryRegion].filter(Boolean).join(', ')
      if (fullIdAddress) text += `Dirección:        ${fullIdAddress}\n`
    } else if (type === 'contact') {
      if (e.fullName) text += `Nombre Completo:  ${e.fullName}\n`
      if (e.username) text += `Correo Electrónico: ${e.username}\n`
      if (e.phone) text += `Teléfono:         ${e.phone}\n`
      const fullAddress = [e.address1, e.address2, e.city, e.stateProvince, e.zipCode, e.countryRegion].filter(Boolean).join(', ')
      if (fullAddress) text += `Dirección:        ${fullAddress}\n`
    } else if (type === 'wifi') {
      if (e.title) text += `Nombre Wifi (SSID): ${e.title}\n`
      if (e.password) text += `Contraseña Wifi:    ${e.password}\n`
    }

    if (e.customFields && e.customFields.length > 0) {
      text += `Campos personalizados:\n`
      for (const cf of e.customFields) {
        text += `  - ${cf.name}: ${cf.value}\n`
      }
    }

    if (e.passwordHistory && e.passwordHistory.length > 0) {
      text += `Historial de contraseñas (${e.passwordHistory.length}):\n`
      for (const ph of e.passwordHistory) {
        const dt = ph.changedAt || ph.updatedAt || ''
        text += `  - ${ph.password}${dt ? ` (${dt})` : ''}\n`
      }
    }

    if (e.notes) {
      text += `Notas:\n${e.notes.split('\n').map(line => `  ${line}`).join('\n')}\n`
    }

    text += `\n`
  })

  text += `======================================================================
               FIN DEL REPORTE - MANTÉN ESTE ARCHIVO SEGURO
======================================================================\n`

  return text
}
