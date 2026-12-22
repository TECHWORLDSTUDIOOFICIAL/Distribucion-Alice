import { createClient } from '@supabase/supabase-js'
import { activo, claveSesion } from './db'

// Clave publicable: es segura en el navegador, los permisos los impone la base de datos (RLS).
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://duxllxkrtwxujvwzqbqr.supabase.co' // la variable solo se usa en pruebas
export const SUPABASE_CLAVE = 'sb_publishable_e1a3uv_I3X3BEHsR5HNTtw_zyIWDBFG'
export const supabase = createClient(SUPABASE_URL, SUPABASE_CLAVE, activo ? { auth: { storageKey: claveSesion(activo) } } : undefined)

/** Llama a la base de datos y lanza un Error con mensaje legible si falla. */
export async function rpc(nombre: string, args: object) {
  const { data, error, status } = await supabase.rpc(nombre, args)
  if (error) throw new Error(status === 0 ? 'Necesita conexión a internet para hacer esto' : error.message)
  return data
}

/** El servidor no respondió: se puede seguir con lo guardado en el equipo. */
export class SinServidor extends Error { constructor() { super('No se pudo conectar. Revise su internet e intente de nuevo') } }

export async function usuarios<T = { ok: true }>(body: object): Promise<T> {
  const { data, error } = await Promise.race([supabase.functions.invoke('usuarios', { body }),
    new Promise<never>((_, mal) => setTimeout(() => mal(new SinServidor()), 15_000))])
  if (!error) return data as T
  const r = (error as { context?: unknown }).context
  if (!(r instanceof Response) || r.status >= 500) throw new SinServidor()
  const j = await r.json().catch(() => null)
  throw Object.assign(new Error(j?.error ?? 'No se pudo completar. Intente de nuevo'), { equipo: j?.equipo })
}
