import { useState, type FormEvent } from 'react'
import { supabase, usuarios } from '../lib/supabase'
import type { Perfil } from '../lib/db'
import { Campo } from '../ui'

export default function Entrar({ listo }: { listo: (p: Perfil) => void }) {
  const [inicial, setInicial] = useState(false)
  const [error, setError] = useState(''); const [ocupado, setOcupado] = useState(false)
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const email = f.email.trim(), password = f.password
    setError(''); setOcupado(true)
    try {
      if (inicial) { await usuarios({ accion: 'setup', codigo: f.codigo, nombre: f.nombre, email, password }); setInicial(false) }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw new Error(error.code === 'invalid_credentials' ? 'Correo o contraseña incorrectos' : error.name === 'AuthRetryableFetchError' ? 'Necesita internet para entrar por primera vez' : error.message)
      const { data: p, error: e2 } = await supabase.from('perfiles').select('id,nombre,email,rol,activo').eq('id', data.user.id).maybeSingle()
      if (e2) throw new Error('No se pudo cargar su usuario. Intente de nuevo')
      if (!p) { await supabase.auth.signOut({ scope: 'local' }); throw new Error('Su usuario no tiene acceso. Hable con el administrador') }
      listo(p as Perfil)
    } catch (x) { setError((x as Error).message); setOcupado(false) }
  }
  return (
    <div className="entrada"><form className="tarjeta" onSubmit={enviar}>
      <img src="./logo.png" alt="Distribución Alice" />
      <h1 style={{ fontSize: '1.2rem', textAlign: 'center' }}>{inicial ? 'Crear administrador' : 'Iniciar sesión'}</h1>
      {inicial && <><Campo t="Código de activación" name="codigo" required autoComplete="off" /><Campo t="Su nombre" name="nombre" required autoComplete="name" /></>}
      <Campo t="Correo" name="email" type="email" required autoComplete="username" />
      <Campo t="Contraseña" name="password" type="password" required minLength={inicial ? 8 : undefined} autoComplete={inicial ? 'new-password' : 'current-password'} ayuda={inicial ? 'Mínimo 8 caracteres' : undefined} />
      {error && <div className="nota malo" role="alert">{error}</div>}
      <button className="boton pri grande" disabled={ocupado}>{ocupado ? 'Un momento…' : inicial ? 'Crear y entrar' : 'Entrar'}</button>
      <button type="button" className="enlace chico" onClick={() => { setInicial(!inicial); setError('') }}>{inicial ? 'Ya tengo usuario' : 'Es la primera vez: activar el sistema'}</button>
    </form></div>
  )
}
