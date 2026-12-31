// Hora oficial española: servidor NTP del Real Observatorio de la Armada.
import dgram from 'node:dgram'

const SERVERS = ['hora.roa.es', 'es.pool.ntp.org', 'time.cloudflare.com']
const EPOCH = 2208988800000
export const clock = { offset: 0, source: null, checkedAt: 0 }
export const now = () => Date.now() + clock.offset

function query(host) {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4')
    const done = (f, v) => { clearTimeout(t); try { s.close() } catch {} f(v) }
    const t = setTimeout(() => done(reject, new Error('sin respuesta')), 3000)
    s.on('error', e => done(reject, e))
    const pkt = Buffer.alloc(48); pkt[0] = 0x23
    let t0
    s.on('message', m => {
      const t3 = Date.now()
      if (m.length < 48 || m[1] === 0 || m[1] > 15) return done(reject, new Error('respuesta no válida'))
      const ts = o => m.readUInt32BE(o) * 1000 + m.readUInt32BE(o + 4) * 1000 / 2 ** 32 - EPOCH
      done(resolve, ((ts(32) - t0) + (ts(40) - t3)) / 2)
    })
    t0 = Date.now()
    s.send(pkt, 123, host, e => e && done(reject, e))
  })
}

export async function sync() {
  for (const h of SERVERS) {
    try {
      clock.offset = Math.round(await query(h)); clock.source = h; clock.checkedAt = Date.now()
      return
    } catch {}
  }
  // Sin respuesta se conserva el último ajuste conocido.
}

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const asUTC = ms => { const p = Object.fromEntries(fmt.formatToParts(ms).map(x => [x.type, x.value]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) }

// "2027-01-01T00:00" en Madrid -> milisegundos UTC
export function madridToMs(str) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(str)) return NaN
  const wall = Date.parse(str + 'Z')
  if (Number.isNaN(wall)) return NaN
  let t = wall
  for (let i = 0; i < 2; i++) t = wall - (asUTC(t) - t)
  return t
}
