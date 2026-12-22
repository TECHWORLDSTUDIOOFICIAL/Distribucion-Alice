import Dexie from 'dexie'
import { createClient } from '@supabase/supabase-js'
import { BaseLocal, claveSesion, guardarPerfil, type Perfil } from './db'
import { SinServidor, SUPABASE_CLAVE, SUPABASE_URL, usuarios } from './supabase'

/** Lo que muestra el panel. Se guarda en el equipo para poder elegir usuario sin internet. */
export type Persona = Pick<Perfil, 'id' | 'nombre' | 'rol'> & { con_pin: boolean }
interface Llave { sal: string; hash: string; fallos: number; hasta: number }

const leer = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }
const EQUIPO = 'alice.equipo', PANEL = 'alice.panel', llaveDe = (id: string) => `alice.llave.${id}`
export const equipo = () => localStorage.getItem(EQUIPO)
export const panel = () => leer<Persona[]>(PANEL) ?? []
export const guardarPanel = (l: Persona[]) => localStorage.setItem(PANEL, JSON.stringify(l.map(({ id, nombre, rol, con_pin }) => ({ id, nombre, rol, con_pin }))))

function nombreEquipo() {
  const a = navigator.userAgent
  const so = /Android/.test(a) ? 'Android' : /iPhone|iPad/.test(a) ? 'iPhone o iPad' : /Windows/.test(a) ? 'Windows' : /Mac/.test(a) ? 'Mac' : 'Linux'
  return `${so}${/Android/.test(a) ? ` ${a.match(/Android [\d.]+; ([^;)]+)/)?.[1]?.replace(/ Build.*/, '') ?? ''}` : ''}`.trim()
}

/** Correo y contraseña del administrador. Devuelve el nombre si todavía falta que cree su código. */
export async function abrirEquipo(email: string, password: string, pin?: string): Promise<string | null> {
  const r = await usuarios<{ falta_pin?: boolean; nombre?: string; equipo?: string; usuarios?: Persona[] }>({ accion: 'abrir', email, password, pin, equipo_nombre: nombreEquipo() })
  if (r.falta_pin) return r.nombre!
  localStorage.setItem(EQUIPO, r.equipo!); guardarPanel(r.usuarios!)
  // Sesión del sistema anterior. Los documentos pendientes no se tocan: están en la base local de cada usuario.
  Object.keys(localStorage).filter((k) => k.startsWith('sb-') || k === 'alice.perfil').forEach((k) => localStorage.removeItem(k))
  return null
}
export function desvincular() {
  Object.keys(localStorage).filter((k) => k === EQUIPO || k === PANEL || /^alice\.(llave|ses|perfil)\./.test(k)).forEach((k) => localStorage.removeItem(k))
  bloquear()
}
export async function refrescarPanel() {
  try { guardarPanel((await usuarios<{ usuarios: Persona[] }>({ accion: 'panel', equipo: equipo() })).usuarios) }
  catch (e) { if ((e as { equipo?: boolean }).equipo === false) desvincular() }
}

/** Documentos sin enviar de cada persona en este equipo. */
export async function pendientesDe(id: string) {
  if (!(await Dexie.exists(`alice-${id}`))) return 0
  const b = new BaseLocal(id)
  try { return await b.cola.count() } finally { b.close() }
}

// ---------- Código guardado para entrar sin internet ----------
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function derivar(pin: string, sal: string) {
  const t = new TextEncoder(), k = await crypto.subtle.importKey('raw', t.encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: t.encode(sal), iterations: 210_000 }, k, 256))
}
export async function guardarLlave(id: string, pin: string) {
  const sal = hex(crypto.getRandomValues(new Uint8Array(16)))
  localStorage.setItem(llaveDe(id), JSON.stringify({ sal, hash: await derivar(pin, sal), fallos: 0, hasta: 0 } satisfies Llave))
}

/** Ya entró antes en este equipo: su código sirve aunque no haya señal. */
export const listoSinInternet = (id: string) => !!leer(llaveDe(id)) && !!leer(`alice.perfil.${id}`)

export async function entrar(u: Persona, pin: string) {
  const ll = leer<Llave>(llaveDe(u.id))
  if (navigator.onLine) {
    try {
      const r = await usuarios<{ llave: string; perfil: Perfil }>({ accion: 'entrar', equipo: equipo(), usuario: u.id, pin })
      const c = createClient(SUPABASE_URL, SUPABASE_CLAVE, { auth: { storageKey: claveSesion(u.id), autoRefreshToken: false } })
      const { error } = await c.auth.verifyOtp({ token_hash: r.llave, type: 'email' })
      if (error?.name === 'AuthRetryableFetchError') throw new SinServidor()
      if (error) throw new Error('No se pudo entrar. Intente de nuevo')
      guardarPerfil(r.perfil); await guardarLlave(u.id, pin)
      return activar(u.id)
    } catch (e) {
      if (!(e instanceof SinServidor)) {
        if ((e as { equipo?: boolean }).equipo === false) { desvincular(); return }
        // El servidor ya no acepta este código: que tampoco sirva sin internet.
        if (ll && (await derivar(pin, ll.sal)) === ll.hash) localStorage.removeItem(llaveDe(u.id))
        throw e
      }
    }
  }
  if (!ll) throw new Error(`${u.nombre} necesita internet la primera vez que entra en este equipo`)
  if (ll.hasta > Date.now()) throw new Error(`Demasiados intentos. Espere ${Math.ceil((ll.hasta - Date.now()) / 6e4)} min`)
  if ((await derivar(pin, ll.sal)) !== ll.hash) {
    const fallos = ll.fallos + 1
    localStorage.setItem(llaveDe(u.id), JSON.stringify({ ...ll, fallos, hasta: fallos >= 5 ? Date.now() + Math.min(60, 2 ** (fallos - 5)) * 6e4 : 0 }))
    throw new Error('Código incorrecto')
  }
  localStorage.setItem(llaveDe(u.id), JSON.stringify({ ...ll, fallos: 0, hasta: 0 }))
  activar(u.id)
}

// ---------- Usuario activo de esta ventana ----------
// Se recarga para que cada usuario arranque con su sesión y su base de datos, sin restos del anterior.
const recargar = () => { history.replaceState(null, '', location.pathname); location.reload() }
function activar(id: string) { sessionStorage.setItem('alice.activo', id); sessionStorage.setItem('alice.uso', String(Date.now())); recargar() }
export function bloquear() { sessionStorage.removeItem('alice.activo'); recargar() }

const MINUTOS = 15
/** Pide el código otra vez tras 15 minutos sin tocar la pantalla. */
export function vigilarInactividad() {
  let ult = Number(sessionStorage.getItem('alice.uso')) || Date.now()
  const revisar = () => { if (Date.now() - ult > MINUTOS * 6e4) { bloquear(); return true } return false }
  const uso = () => { if (revisar()) return; ult = Date.now(); sessionStorage.setItem('alice.uso', String(ult)) }
  const ev = ['pointerdown', 'keydown', 'scroll'] as const
  ev.forEach((e) => addEventListener(e, uso, { capture: true, passive: true })); document.addEventListener('visibilitychange', revisar); addEventListener('alice:volver', revisar)
  const t = setInterval(revisar, 20_000)
  if (!revisar()) uso()
  return () => { ev.forEach((e) => removeEventListener(e, uso, { capture: true })); document.removeEventListener('visibilitychange', revisar); removeEventListener('alice:volver', revisar); clearInterval(t) }
}
