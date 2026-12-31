import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { clock, now, sync, madridToMs } from './reloj.js'
import { whatsapp, simulado, isLidUser, isPnUser, jidNormalizedUser } from './whatsapp.js'

const DIR = process.env.DATA_DIR || './data'
const SIM = process.env.SIMULAR === '1'
const FILE = path.join(DIR, 'estado.json')
const GRACE = 30 * 60e3 // si se llega más tarde que esto, no se envía solo
fs.mkdirSync(DIR, { recursive: true })

// contacts: clave -> {name, notify, lid}; drafts: clave -> {on, text}; plan: {at, status, jobs}
let db = { contacts: {}, lids: {}, drafts: {}, plan: null }
if (fs.existsSync(FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }
let version = 1, dirty = false
const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); dirty = false }
setInterval(() => { if (dirty) save() }, 1000)

// Un mensaje a medias al apagarse pudo salir: no se repite, se avisa.
for (const j of db.plan?.jobs || []) if (j.status === 'enviando') { j.status = 'dudoso'; j.error = 'El programa se cerró mientras lo enviaba. Míralo en el chat.' }

function link(lid, pn) {
  if (!lid || !pn) return
  lid = jidNormalizedUser(lid); pn = jidNormalizedUser(pn)
  db.lids[lid] = pn
  if (db.contacts[lid]) {
    db.contacts[pn] = { ...db.contacts[lid], ...db.contacts[pn] }; delete db.contacts[lid]
    if (db.drafts[lid]) { db.drafts[pn] ??= db.drafts[lid]; delete db.drafts[lid] }
    version++
  }
  dirty = true
}
function onContact(c) {
  if (!c?.id) return
  const id = jidNormalizedUser(c.id)
  const pn = c.phoneNumber ? jidNormalizedUser(c.phoneNumber) : isPnUser(id) ? id : null
  const lid = c.lid ? jidNormalizedUser(c.lid) : isLidUser(id) ? id : null
  if (!pn && !lid) return // grupos, canales y estados
  link(lid, pn)
  const key = pn || db.lids[lid] || lid
  const old = db.contacts[key] || {}
  const next = { name: 'name' in c && c.name ? c.name : old.name, notify: c.notify || c.verifiedName || old.notify }
  if (db.contacts[key] && next.name === old.name && next.notify === old.notify) return
  db.contacts[key] = next; version++; dirty = true
}
const ORDER = { enviando: 0, dudoso: 0, enviado: 2, entregado: 3 }
const acks = new Map() // acuses que llegan antes de conocer el id
function onAck(id, status) {
  const j = db.plan?.jobs.find(x => x.msgId === id)
  if (!j) { acks.set(id, status); return }
  if (status === 0) { j.status = 'error'; j.error = 'WhatsApp rechazó el mensaje' }
  else { const s = status >= 3 ? 'entregado' : status === 2 ? 'enviado' : null; if (s && ORDER[s] > (ORDER[j.status] ?? 0)) { j.status = s; j.error = undefined } }
  dirty = true
}
const testTexts = new Map()
const getText = id => testTexts.get(id) || db.plan?.jobs.find(j => j.msgId === id)?.text
const wa = SIM ? simulado({ onContact, onAck }) : whatsapp({ dir: DIR, onContact, onLid: link, onAck, getText })

const sleep = ms => new Promise(r => setTimeout(r, ms))
const label = k => db.contacts[k]?.name || db.contacts[k]?.notify || '+' + k.split('@')[0]
const withTimeout = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw Object.assign(new Error('Sin respuesta de WhatsApp. Míralo en el chat.'), { unsure: true }) })])

let running = false
async function run() {
  running = true
  const plan = db.plan
  try {
    plan.status = 'enviando'; save()
    for (const j of plan.jobs) {
      if (j.status !== 'pendiente') continue
      while (wa.status !== 'conectado' && now() - plan.at < GRACE && db.plan === plan && plan.status === 'enviando') await sleep(250)
      if (db.plan !== plan || plan.status !== 'enviando') return
      if (wa.status !== 'conectado') break
      j.status = 'enviando'; j.sentAt = now(); save() // se guarda antes de enviar para no duplicar nunca
      try {
        j.msgId = await withTimeout(wa.send(j.id, j.text), 45e3)
        if (acks.has(j.msgId)) onAck(j.msgId, acks.get(j.msgId))
      } catch (e) { j.status = e.unsure ? 'dudoso' : 'error'; j.error = e.message }
      save()
      await sleep(1000 + Math.random() * 1500) // pausa corta: menos aspecto de spam
    }
    if (plan.status === 'enviando') plan.status = plan.jobs.some(j => j.status === 'pendiente') ? 'perdido' : 'terminado'
    save()
  } finally { running = false }
}
setInterval(() => {
  const p = db.plan
  if (!p || running || !['programado', 'enviando'].includes(p.status) || now() < p.at) return
  if (now() - p.at > GRACE) { p.status = 'perdido'; return save() }
  run().catch(console.error)
}, 100)

const bad = m => { throw Object.assign(new Error(m), { http: 400 }) }
const locked = () => ['programado', 'enviando'].includes(db.plan?.status)
const api = {
  estado: ({ v }) => ({
    now: now(), clock: { offset: clock.offset, source: clock.source }, sim: SIM,
    wa: { status: wa.status, qr: wa.qr, detail: wa.detail, me: wa.me }, plan: db.plan, version,
    contacts: v === version ? undefined : Object.keys(db.contacts).filter(k => k !== wa.me)
      .map(k => ({ id: k, label: label(k), saved: !!db.contacts[k].name, phone: isPnUser(k) ? '+' + k.split('@')[0].split(':')[0] : '', ...(db.drafts[k] || {}) }))
      .sort((a, b) => b.saved - a.saved || a.label.localeCompare(b.label, 'es'))
  }),
  borrador: ({ id, on, text }) => {
    if (locked()) bad('Cancela la programación para cambiar los mensajes')
    if (!db.contacts[id] || typeof text !== 'string' || text.length > 4000) bad('Datos no válidos')
    db.drafts[id] = { on: !!on, text }; dirty = true; return {}
  },
  programar: ({ at }) => {
    if (locked()) bad('Ya hay un envío programado')
    const ms = madridToMs(String(at))
    if (!(ms > now())) bad('Esa hora de Madrid ya ha pasado')
    const ids = Object.keys(db.drafts).filter(k => db.drafts[k].on && db.contacts[k])
    if (!ids.length) bad('Marca al menos un contacto')
    const empty = ids.filter(k => !db.drafts[k].text.trim())
    if (empty.length) bad('Falta el mensaje de: ' + empty.map(label).join(', '))
    db.plan = { at: ms, status: 'programado', jobs: ids.map(k => ({ id: k, name: label(k), text: db.drafts[k].text.trim(), status: 'pendiente' })) }
    save(); return {}
  },
  cancelar: () => { if (locked()) { db.plan.status = 'cancelado'; save() } return {} },
  reintentar: () => {
    if (running || locked() || !db.plan) bad('Todavía se está enviando')
    if (wa.status !== 'conectado') bad('WhatsApp no está conectado')
    const l = db.plan.jobs.filter(j => ['error', 'pendiente'].includes(j.status))
    if (!l.length) bad('No hay nada que reintentar')
    l.forEach(j => { j.status = 'pendiente'; j.error = undefined; j.msgId = undefined })
    db.plan.at = now(); db.plan.status = 'programado'; save(); return {}
  },
  prueba: async () => {
    if (wa.status !== 'conectado') bad('WhatsApp no está conectado')
    const text = 'Prueba del felicitador: funciona ✅'
    testTexts.set(await withTimeout(wa.send(wa.me, text), 45e3), text); return {}
  },
  anadir: async ({ name, phone }) => {
    if (wa.status !== 'conectado') bad('WhatsApp no está conectado')
    let p = String(phone).replace(/[^\d+]/g, '').replace(/^00/, '').replace(/\+/g, '')
    if (/^[67]\d{8}$/.test(p)) p = '34' + p
    if (!/^\d{8,15}$/.test(p)) bad('Teléfono no válido')
    const jid = await withTimeout(wa.lookup(p), 20e3)
    if (!jid) bad('Ese número no tiene WhatsApp')
    const n = String(name || '').trim().slice(0, 80)
    onContact({ id: jid, name: n || '+' + p }); return {}
  }
}

const page = fs.readFileSync(new URL('./public/index.html', import.meta.url))
http.createServer(async (req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' }); res.end(body) }
  // Solo se aceptan peticiones hechas desde la propia página.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(403, '{"error":"Entra por localhost"}')
  if (req.method === 'GET' && req.url === '/') return send(200, page, 'text/html')
  const fn = req.method === 'POST' && req.url.startsWith('/api/') && Object.hasOwn(api, req.url.slice(5)) && api[req.url.slice(5)]
  if (!fn) return send(404, '{"error":"No existe"}')
  if (req.headers['content-type'] !== 'application/json') return send(415, '{"error":"Formato no válido"}')
  try {
    let raw = ''
    for await (const c of req) { raw += c; if (raw.length > 1e5) bad('Demasiado largo') }
    send(200, JSON.stringify(await fn(JSON.parse(raw || '{}'))))
  } catch (e) { if (!e.http) console.error(e); send(e.http || 500, JSON.stringify({ error: e.message })) }
}).listen(process.env.PORT || 3000, () => console.log('Listo en el puerto', process.env.PORT || 3000))

sync().then(() => console.log('Reloj:', clock)); setInterval(sync, 5 * 60e3)
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { save(); process.exit(0) })
