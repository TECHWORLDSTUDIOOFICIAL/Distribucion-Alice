// Administra usuarios. Valida al llamador por su cuenta (sesión de un admin activo, equipo autorizado
// más código personal, o código de un solo uso para el primer administrador), por eso se publica con verify_jwt = false.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const res = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
class Aviso extends Error {}

async function llamar<T>(f: string, args: object = {}): Promise<T> {
  const { data, error } = await db.rpc(f, args)
  if (error) throw error
  return data as T
}
const sha = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('')
async function ponerPin(id: string, pin: unknown) {
  const mal = await llamar<string>('srv_poner_pin', { p_usuario: id, p_pin: String(pin ?? '') })
  if (mal) throw new Aviso(mal)
}
// Quien entra solo con código no tiene correo: se usa uno interno al que nunca se envía nada.
const INTERNO = '@usuarios.alice.invalid'
const COLS = 'id,nombre,email,rol,activo,permisos,con_pin'
async function panel() {
  const { data, error } = await db.from('perfiles').select('id,nombre,rol,con_pin').eq('activo', true).order('nombre')
  if (error) throw error
  return data
}

async function crear(b: Record<string, unknown>, rol: string) {
  const nombre = String(b.nombre ?? '').trim()
  const conPin = b.pin !== undefined
  const email = conPin ? crypto.randomUUID() + INTERNO : String(b.email ?? '').trim().toLowerCase()
  const password = conPin ? crypto.randomUUID() + crypto.randomUUID() : String(b.password ?? '')
  if (!nombre || !email.includes('@')) throw new Aviso('Escriba nombre y correo válidos')
  if (password.length < 8) throw new Aviso('La contraseña debe tener al menos 8 caracteres')
  const { data, error } = await db.auth.admin.createUser({ email, password: password.slice(0, 72), email_confirm: true })
  if (error) throw new Aviso(error.code === 'email_exists' ? 'Ese correo ya está registrado' : error.message)
  try {
    const { error: e2 } = await db.from('perfiles').insert({ id: data.user.id, nombre, email, rol, ...(Array.isArray(b.permisos) ? { permisos: b.permisos } : {}) })
    if (e2) throw e2
    if (conPin) await ponerPin(data.user.id, b.pin)
  } catch (e) {
    await db.from('perfiles').delete().eq('id', data.user.id)
    await db.auth.admin.deleteUser(data.user.id)
    throw e
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const b = await req.json()
    if (b.accion === 'setup') {
      const codigo = String(b.codigo ?? '').trim()
      const { data: ok, error } = await db.rpc('usar_codigo_setup', { p_codigo: codigo })
      if (error) throw error
      if (!ok) throw new Aviso('Código inválido o ya utilizado')
      try {
        await crear(b, 'admin')
      } catch (e) {
        await db.rpc('usar_codigo_setup', { p_codigo: codigo, p_revertir: true })
        throw e
      }
      return res({ ok: true })
    }

    // Correo y contraseña de un administrador: autoriza este equipo. Si trae un código, además se lo asigna a él.
    if (b.accion === 'abrir') {
      const cli = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data, error } = await cli.auth.signInWithPassword({ email: String(b.email ?? '').trim(), password: String(b.password ?? '') })
      if (error) throw new Aviso(error.code === 'invalid_credentials' || error.code === 'validation_failed' ? 'Correo o contraseña incorrectos' : error.status === 429 ? 'Demasiados intentos. Espere unos minutos' : 'No se pudo entrar. Intente de nuevo')
      await cli.auth.signOut({ scope: 'local' })
      const { data: p, error: e } = await db.from('perfiles').select(COLS).eq('id', data.user.id).maybeSingle()
      if (e) throw e
      if (!p?.activo || p.rol !== 'admin') throw new Aviso('Use el correo y la contraseña del administrador')
      if (b.pin !== undefined) await ponerPin(p.id, b.pin)
      else if (!p.con_pin) return res({ falta_pin: true, nombre: p.nombre })
      const equipo = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('')
      await llamar('srv_autorizar_equipo', { p_token_hash: await sha(equipo), p_nombre: String(b.equipo_nombre ?? '') })
      return res({ equipo, usuarios: await panel() })
    }

    if (b.accion === 'panel' || b.accion === 'entrar') {
      const equipo = await llamar<string | null>('srv_equipo', { p_token_hash: await sha(String(b.equipo ?? '')) })
      if (!equipo) return res({ error: 'Este equipo ya no está autorizado', equipo: false }, 403)
      if (b.accion === 'panel') return res({ usuarios: await panel() })
      const id = String(b.usuario ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Aviso('Usuario no encontrado')
      const mal = await llamar<string>('srv_revisar_pin', { p_equipo: equipo, p_usuario: id, p_pin: String(b.pin ?? '') })
      if (mal) throw new Aviso(mal)
      const { data: p, error } = await db.from('perfiles').select(COLS).eq('id', id).single()
      if (error) throw error
      const { data: l, error: e } = await db.auth.admin.generateLink({ type: 'magiclink', email: p.email })
      if (e) throw e
      return res({ llave: l.properties.hashed_token, perfil: p })
    }

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '')
    const { data: { user } } = await db.auth.getUser(token)
    if (!user) return res({ error: 'Inicie sesión de nuevo' }, 401)
    const { data: yo } = await db.from('perfiles').select('rol,activo').eq('id', user.id).maybeSingle()
    if (!yo?.activo || yo.rol !== 'admin') return res({ error: 'Solo el administrador puede hacer esto' }, 403)

    const rol = b.rol === 'admin' ? 'admin' : 'vendedor'
    if (b.accion === 'crear') {
      await crear(b, rol)
    } else if (b.accion === 'actualizar') {
      const id = String(b.id)
      if (id === user.id && (rol !== 'admin' || b.activo === false)) throw new Aviso('No puede quitarse el acceso a usted mismo')
      if (!String(b.nombre ?? '').trim()) throw new Aviso('Escriba el nombre')
      if (b.password && String(b.password).length < 8) throw new Aviso('La contraseña debe tener al menos 8 caracteres')
      const { data, error } = await db.from('perfiles')
        .update({ nombre: String(b.nombre).trim(), rol, activo: b.activo !== false, ...(Array.isArray(b.permisos) ? { permisos: b.permisos } : {}) }).eq('id', id).select('id')
      if (error) throw error
      if (!data.length) throw new Aviso('Usuario no encontrado')
      if (b.password) {
        const { error: e } = await db.auth.admin.updateUserById(id, { password: String(b.password) })
        if (e) throw new Aviso(e.message)
      }
      if (b.pin) await ponerPin(id, b.pin)
      // Código nuevo o acceso retirado: las sesiones abiertas de esa persona dejan de servir.
      if (id !== user.id && (b.pin || b.activo === false)) await llamar('srv_cerrar_sesiones', { p_usuario: id })
    } else if (b.accion === 'equipos') {
      return res({ equipos: await llamar('srv_equipos') })
    } else if (b.accion === 'quitar_equipo') {
      await llamar('srv_quitar_equipo', { p_equipo: String(b.id) })
    } else throw new Aviso('Acción desconocida')
    return res({ ok: true })
  } catch (e) {
    if (e instanceof Aviso) return res({ error: e.message }, 400)
    console.error(e)
    return res({ error: 'Error interno, intente de nuevo' }, 500)
  }
})
