import { createClient } from '@supabase/supabase-js'

// Clave publicable: es segura en el navegador, los permisos los impone la base de datos (RLS).
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://duxllxkrtwxujvwzqbqr.supabase.co' // la variable solo se usa en pruebas
export const SUPABASE_CLAVE = 'sb_publishable_e1a3uv_I3X3BEHsR5HNTtw_zyIWDBFG'
export const supabase = createClient(SUPABASE_URL, SUPABASE_CLAVE)

/** Llama a la base de datos y lanza un Error con mensaje legible si falla. */
export async function rpc(nombre: string, args: object) {
  const { data, error, status } = await supabase.rpc(nombre, args)
  if (error) throw new Error(status === 0 ? 'Necesita conexión a internet para hacer esto' : error.message)
  return data
}

export async function usuarios(body: object) {
  const { error } = await supabase.functions.invoke('usuarios', { body })
  if (!error) return
  const r = (error as { context?: unknown }).context
  const msg = r instanceof Response ? (await r.json().catch(() => null))?.error : null
  throw new Error(msg ?? 'No se pudo conectar. Revise su internet e intente de nuevo')
}
