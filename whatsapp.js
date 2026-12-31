import fs from 'node:fs'
import path from 'node:path'
import pino from 'pino'
import QRCode from 'qrcode'
import { makeWASocket, useMultiFileAuthState, makeCacheableSignalKeyStore, fetchLatestWaWebVersion,
  jidNormalizedUser, isLidUser, isPnUser } from 'baileys'

const logger = pino({ level: process.env.LOG_LEVEL || 'error' })

// Conecta con WhatsApp como dispositivo vinculado y avisa de contactos y acuses.
export function whatsapp({ dir, onContact, onLid, onAck, getText }) {
  const wa = { status: 'conectando', qr: null, me: null, detail: '' }
  const auth = path.join(dir, 'auth')
  let sock, version, fails = 0

  async function start() {
    fs.mkdirSync(auth, { recursive: true })
    const { state, saveCreds } = await useMultiFileAuthState(auth)
    const s = sock = makeWASocket({
      ...(version ? { version } : {}), logger, markOnlineOnConnect: false, syncFullHistory: false,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      countryCode: 'ES',
      getMessage: async k => { const t = getText(k.id); return t ? { conversation: t } : undefined }
    })
    s.ev.on('creds.update', saveCreds)
    s.ev.on('contacts.upsert', l => l.forEach(onContact))
    s.ev.on('contacts.update', l => l.forEach(onContact))
    s.ev.on('messaging-history.set', h => h.contacts?.forEach(onContact))
    s.ev.on('lid-mapping.update', m => [m].flat().forEach(x => onLid(x.lid, x.pn)))
    s.ev.on('messages.update', l => l.forEach(({ key, update }) => {
      if (key.fromMe && update.status != null) onAck(key.id, Number(update.status))
    }))
    s.ev.on('message-receipt.update', l => l.forEach(({ key }) => { if (key.fromMe) onAck(key.id, 3) }))
    s.ev.on('connection.update', async u => {
      if (s !== sock) return
      if (u.qr) { wa.qr = await QRCode.toDataURL(u.qr, { width: 300, margin: 2 }); wa.status = 'qr' }
      if (u.connection === 'open') {
        Object.assign(wa, { status: 'conectado', qr: null, detail: '', me: jidNormalizedUser(s.user.id) }); fails = 0
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode
        console.log('Conexión cerrada', code, u.lastDisconnect?.error?.message)
        Object.assign(wa, { status: 'conectando', qr: null })
        if (code === 440) { wa.status = 'error'; wa.detail = 'Otra copia de este programa usa la misma sesión.'; return }
        if (code === 403) { wa.status = 'error'; wa.detail = 'WhatsApp ha rechazado la cuenta. Ábrela en el móvil para ver el motivo.'; return }
        if (code === 401) { fs.rmSync(auth, { recursive: true, force: true }); wa.me = null; wa.detail = 'Se cerró la sesión. Escanea el código otra vez.' }
        if (code === 405) version = (await fetchLatestWaWebVersion()).version
        const wait = code === 515 ? 0 : Math.min(1000 * 2 ** fails++, 15000)
        setTimeout(boot, wait)
      }
    })
  }
  const boot = () => start().catch(e => { console.error(e); wa.detail = e.message; setTimeout(boot, 5000) })
  boot()

  wa.send = async (jid, text) => (await sock.sendMessage(jid, { text }))?.key?.id
  wa.lookup = async phone => { const r = await sock.onWhatsApp(phone); return r?.find(x => x.exists)?.jid }
  return wa
}

export { isLidUser, isPnUser, jidNormalizedUser }

// Modo de prueba: no se conecta a WhatsApp ni envía nada.
export function simulado({ onContact, onAck }) {
  let n = 0
  const wa = { status: 'conectado', qr: null, me: '34600000000@s.whatsapp.net', detail: '', sent: [] }
  setTimeout(() => {
    onContact({ id: '111@lid', notify: 'martita' })
    onContact({ id: '34600000001@s.whatsapp.net', lid: '111@lid', name: 'Marta' })
    onContact({ id: '34600000002@s.whatsapp.net', name: 'Álvaro' })
    onContact({ id: '34600000003@s.whatsapp.net', name: 'Falla' })
    onContact({ id: '222@lid', notify: 'Xoel' })
    onContact({ id: '123@g.us', name: 'Un grupo' })
  }, 100)
  wa.send = async (jid, text) => {
    if (jid.startsWith('34600000003')) throw new Error('fallo simulado')
    const id = 'SIM' + ++n; console.log('SIMULADO', new Date().toISOString(), jid, JSON.stringify(text))
    setTimeout(() => onAck(id, 2), 200); setTimeout(() => onAck(id, 3), 600)
    return id
  }
  wa.lookup = async p => p.endsWith('9') ? undefined : p + '@s.whatsapp.net'
  return wa
}
