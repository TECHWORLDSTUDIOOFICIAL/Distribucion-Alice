import { useEffect, useState, type FormEvent } from 'react'
import { Delete, LogIn, UserRound } from 'lucide-react'
import { abrirEquipo, desvincular, entrar, equipo, listoSinInternet, panel, pendientesDe, refrescarPanel, type Persona } from '../lib/acceso'
import { usuarios } from '../lib/supabase'
import { Campo, Ventana } from '../ui'

const soloNumeros = { inputMode: 'numeric' as const, pattern: '[0-9]{4,6}', minLength: 4, maxLength: 6, autoComplete: 'off', title: 'De 4 a 6 números' }

/** Paso 1: correo y contraseña del administrador. Se hace una sola vez por equipo. */
export function AbrirEquipo({ volver, renovar }: { volver?: () => void; renovar?: boolean }) {
  const [inicial, setInicial] = useState(false); const [cuenta, setCuenta] = useState<{ email: string; password: string; nombre: string } | null>(null)
  const [error, setError] = useState(''); const [ocupado, setOcupado] = useState(false)
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    setError(''); setOcupado(true)
    try {
      const email = cuenta?.email ?? f.email.trim(), password = cuenta?.password ?? f.password
      if (cuenta && f.pin !== f.pin2) throw new Error('Los dos códigos no coinciden')
      if (inicial && !cuenta) { await usuarios({ accion: 'setup', codigo: f.codigo, nombre: f.nombre, email, password }); setInicial(false) }
      if (renovar && !cuenta) { setCuenta({ email, password, nombre: '' }); setOcupado(false); return }
      const falta = await abrirEquipo(email, password, cuenta ? f.pin : undefined)
      if (falta === null) { sessionStorage.removeItem('alice.activo'); location.reload(); return }
      setCuenta({ email, password, nombre: falta })
    } catch (x) {
      const m = (x as Error).message
      if (cuenta && /contraseña/.test(m)) setCuenta(null)
      setError(m)
    }
    setOcupado(false)
  }
  return <div className="entrada"><form className="tarjeta" onSubmit={enviar} key={cuenta ? 'pin' : 'cuenta'}>
    <img src="./logo.png" alt="Distribución Alice" />
    {cuenta ? <><h1>{cuenta.nombre ? `${cuenta.nombre}, cree su código` : 'Cree su código nuevo'}</h1><p className="suave chico centro">Con este código entrará cada día. No lo comparta: es la llave del administrador.</p>
      <Campo t="Código de 4 a 6 números" name="pin" type="password" required autoFocus {...soloNumeros} /><Campo t="Repita el código" name="pin2" type="password" required {...soloNumeros} /></>
      : <><h1>{inicial ? 'Activar el sistema' : renovar ? 'Cambiar código del administrador' : 'Entrar a la cuenta'}</h1>
        {!inicial && <p className="suave chico centro">{renovar ? 'Confirme el correo y la contraseña del administrador.' : 'Correo y contraseña del administrador. Solo se piden una vez en cada equipo.'}</p>}
        {inicial && <><Campo t="Código de activación" name="codigo" required autoComplete="off" /><Campo t="Su nombre" name="nombre" required autoComplete="name" /></>}
        <Campo t="Correo" name="email" type="email" required autoComplete="username" />
        <Campo t="Contraseña" name="password" type="password" required minLength={inicial ? 8 : undefined} autoComplete={inicial ? 'new-password' : 'current-password'} ayuda={inicial ? 'Mínimo 8 caracteres' : undefined} /></>}
    {error && <div className="nota malo" role="alert">{error}</div>}
    <button className="boton pri grande" disabled={ocupado}>{ocupado ? 'Un momento…' : cuenta ? 'Guardar código' : 'Continuar'}</button>
    {cuenta ? <button type="button" className="enlace chico" onClick={() => { setCuenta(null); setError('') }}>Volver</button> : volver ? <button type="button" className="enlace chico" onClick={volver}>Volver</button>
      : <button type="button" className="enlace chico" onClick={() => { setInicial(!inicial); setError('') }}>{inicial ? 'Ya tengo cuenta' : 'Es la primera vez: activar el sistema'}</button>}
  </form></div>
}

/** Paso 2: elegir quién es y escribir el código. Funciona sin internet para quien ya entró antes en este equipo. */
export function PanelUsuarios() {
  const [l, setL] = useState(panel); const [cola, setCola] = useState<Record<string, number>>({}); const [quien, setQuien] = useState<Persona | null>(null)
  const [otra, setOtra] = useState<'' | 'renovar' | 'desvincular'>('')
  const [red, setRed] = useState(navigator.onLine)
  useEffect(() => {
    const f = () => setRed(navigator.onLine)
    addEventListener('online', f); addEventListener('offline', f)
    return () => { removeEventListener('online', f); removeEventListener('offline', f) }
  }, [])
  useEffect(() => {
    void refrescarPanel().then(() => { if (equipo()) setL(panel()) })
    void Promise.all(panel().map(async (u) => [u.id, await pendientesDe(u.id).catch(() => 0)] as const)).then((x) => setCola(Object.fromEntries(x)))
  }, [])
  if (otra === 'renovar') return <AbrirEquipo renovar volver={() => setOtra('')} />
  const total = Object.values(cola).reduce((s, n) => s + n, 0)
  return <div className="entrada"><div className="tarjeta panel">
    <img src="./logo.png" alt="Distribución Alice" /><h1>¿Quién va a entrar?</h1>
    <div className="personas">{l.map((u) => <button key={u.id} className="persona" onClick={() => setQuien(u)}>
      <span className={`inicial ${u.rol}`} aria-hidden>{u.nombre.trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase()}</span>
      <span className="fuerte nombre">{u.nombre}</span><span className="suave chico">{u.rol === 'admin' ? 'Administrador' : 'Vendedor'}</span>
      {cola[u.id] > 0 ? <span className="placa ambar">{cola[u.id]} por enviar</span> : !u.con_pin ? <span className="placa">Sin código</span> : listoSinInternet(u.id) ? <span className="placa verde">Listo sin internet</span> : !red && <span className="placa">Necesita internet</span>}</button>)}</div>
    <div className="fila envuelve centrada"><button className="enlace chico" onClick={() => setOtra('renovar')}>Olvidé el código del administrador</button><button className="enlace chico" onClick={() => setOtra('desvincular')}>Desvincular este equipo</button></div>
  </div>
    {quien && <Teclado u={quien} cerrar={() => setQuien(null)} />}
    {otra && <Ventana titulo="Desvincular este equipo" cerrar={() => setOtra('')} pie={<><button className="boton" onClick={() => setOtra('')}>Cancelar</button><button className="boton rojo" onClick={desvincular}>Desvincular</button></>}>
      <p>Para volver a usarlo harán falta internet, el correo y la contraseña del administrador.</p>
      {total > 0 && <p className="nota">Hay {total === 1 ? '1 documento' : `${total} documentos`} sin enviar en este equipo. Quedan guardados aquí, pero es mejor enviarlos antes.</p>}</Ventana>}
  </div>
}

function Teclado({ u, cerrar }: { u: Persona; cerrar: () => void }) {
  const [pin, setPin] = useState(''); const [error, setError] = useState(''); const [ocupado, setOcupado] = useState(false)
  const probar = async (p: string) => {
    if (ocupado || p.length < 4) return
    setOcupado(true); setError('')
    try { await entrar(u, p) } catch (e) { setError((e as Error).message); setPin(''); setOcupado(false) }
  }
  const poner = (n: string) => { if (ocupado || pin.length >= 6) return; const p = pin + n; setError(''); setPin(p); if (p.length === 6) void probar(p) }
  const borrar = () => { if (!ocupado) setPin(pin.slice(0, -1)) }
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) { e.preventDefault(); poner(e.key) } else if (e.key === 'Backspace') borrar()
      else if (e.key === 'Enter') { e.preventDefault(); void probar(pin) }
    }
    addEventListener('keydown', f); return () => removeEventListener('keydown', f)
  })
  return <Ventana titulo={u.nombre} cerrar={cerrar}><div className="teclado">
    <UserRound size={30} color="var(--azul)" /><p className="suave">{ocupado ? 'Un momento…' : 'Escriba su código'}</p>
    <div className="puntos" role="status" aria-label={`${pin.length} números escritos`}>{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < pin.length ? 'lleno' : i > 3 ? 'extra' : ''} />)}</div>
    <div className="error" role="alert">{error}</div>
    <div className="teclas">{[...'123456789'].map((n) => <button key={n} disabled={ocupado} onClick={() => poner(n)}>{n}</button>)}
      <button aria-label="Borrar" disabled={ocupado || !pin} onClick={borrar}><Delete size={24} /></button><button disabled={ocupado} onClick={() => poner('0')}>0</button>
      <button className="ok" aria-label="Entrar" disabled={ocupado || pin.length < 4} onClick={() => void probar(pin)}><LogIn size={24} /></button></div>
    {!u.con_pin && <p className="nota">Este usuario aún no tiene código. El administrador se lo asigna en Usuarios.</p>}
    {u.con_pin && !listoSinInternet(u.id) && <p className="suave chico centro">La primera vez en este equipo necesita internet. Después podrá entrar sin señal.</p>}
  </div></Ventana>
}
