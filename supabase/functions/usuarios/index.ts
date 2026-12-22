// Administra usuarios. Valida al llamador por su cuenta (sesión de un admin activo, o código de un solo uso
// para el primer administrador), por eso se publica con verify_jwt = false.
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

async function crear(b: Record<string, unknown>, rol: string) {
  const nombre = String(b.nombre ?? '').trim()
  const email = String(b.email ?? '').trim().toLowerCase()
  const password = String(b.password ?? '')
  if (!nombre || !email.includes('@')) throw new Aviso('Escriba nombre y correo válidos')
  if (password.length < 8) throw new Aviso('La contraseña debe tener al menos 8 caracteres')
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw new Aviso(error.code === 'email_exists' ? 'Ese correo ya está registrado' : error.message)
  const { error: e2 } = await db.from('perfiles').insert({ id: data.user.id, nombre, email, rol })
  if (e2) {
    await db.auth.admin.deleteUser(data.user.id)
    throw e2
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
        .update({ nombre: String(b.nombre).trim(), rol, activo: b.activo !== false }).eq('id', id).select('id')
      if (error) throw error
      if (!data.length) throw new Aviso('Usuario no encontrado')
      if (b.password) {
        const { error: e } = await db.auth.admin.updateUserById(id, { password: String(b.password) })
        if (e) throw new Aviso(e.message)
      }
    } else throw new Aviso('Acción desconocida')
    return res({ ok: true })
  } catch (e) {
    if (e instanceof Aviso) return res({ error: e.message }, 400)
    console.error(e)
    return res({ error: 'Error interno, intente de nuevo' }, 500)
  }
})
