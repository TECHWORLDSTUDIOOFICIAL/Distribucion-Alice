import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Dices, UserPlus } from 'lucide-react'
import { activo, BASICOS, db, PERMISOS, yo, type Perfil, type Permiso, type Rol } from '../lib/db'
import { guardarLlave } from '../lib/acceso'
import { fecha, hora } from '../lib/formato'
import { sincronizar } from '../lib/sync'
import { supabase, usuarios } from '../lib/supabase'
import { ENLACE_APK, VERSION } from '../lib/nativo'
import { Campo, Segmento, Tabla, useAccion, useConfig, Ventana } from '../ui'

interface Equipo { id: string; nombre: string; creado_en: string; usado_en: string; usuarios: string }
const alAzar = () => { for (;;) { const p = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0'); if (!/^(.)\1+$/.test(p) && !'01234567890 09876543210'.includes(p)) return p } }

export function Usuarios() {
  const l = useLiveQuery(() => db.perfiles.toArray(), []); const [ed, setEd] = useState<Perfil | 'nuevo' | null>(null)
  const [eq, setEq] = useState<Equipo[] | null>(null); const [quita, setQuita] = useState<Equipo | null>(null); const [ocupado, correr] = useAccion()
  const cargar = () => usuarios<{ equipos: Equipo[] }>({ accion: 'equipos' }).then((r) => setEq(r.equipos)).catch(() => setEq(null))
  useEffect(() => { void cargar() }, [])
  if (!l) return null
  const cuantos = (u: Perfil) => u.rol === 'admin' ? 'Todos' : `${(u.permisos ?? BASICOS).length} de ${PERMISOS.length}`
  return <><div className="cabeza"><h1>Usuarios</h1><button className="boton pri" onClick={() => setEd('nuevo')}><UserPlus size={18} />Usuario nuevo</button></div>
    <Tabla filas={[...l].sort((a, b) => a.rol.localeCompare(b.rol) || a.nombre.localeCompare(b.nombre))} clave={(u) => u.id} abrir={setEd} vacio="Sin usuarios." cols={[{ t: 'Nombre', v: (u) => <span className="fuerte">{u.nombre}</span> }, { t: 'Rol', v: (u) => u.rol === 'admin' ? 'Administrador' : 'Vendedor' }, { t: 'Permisos', v: cuantos },
      { t: 'Código', v: (u) => <span className={`placa ${u.con_pin ? 'verde' : 'ambar'}`}>{u.con_pin ? 'Asignado' : 'Falta asignarlo'}</span> }, { t: 'Acceso', v: (u) => <span className={`placa ${u.activo ? 'verde' : 'rojo'}`}>{u.activo ? 'Activo' : 'Desactivado'}</span> }]} />
    <section className="tarjeta pila" style={{ marginTop: 18 }}><h2>Equipos autorizados</h2><p className="suave">Aparecen aquí los equipos donde se puso el correo y la contraseña. Quite los que se pierdan o ya no se usen.</p>
      {eq?.length ? <div className="lista">{eq.map((e) => <div key={e.id} className="fila entre" style={{ padding: '10px 0', borderBottom: '1px solid var(--linea)' }}><span className="crece"><span className="fuerte">{e.nombre || 'Equipo'}</span><br /><span className="suave chico">{e.usuarios || 'Nadie ha entrado'} · último acceso {fecha(e.usado_en)} {hora(e.usado_en)}</span></span><button className="boton" onClick={() => setQuita(e)}>Quitar</button></div>)}</div>
        : <p className="suave">{eq ? 'Todavía no hay equipos.' : 'La lista se ve con internet.'}</p>}</section>
    {ed && <EditarUsuario u={ed === 'nuevo' ? undefined : ed} cerrar={() => setEd(null)} />}
    {quita && <Ventana titulo="Quitar equipo" cerrar={() => setQuita(null)} pie={<><button className="boton" onClick={() => setQuita(null)}>Cancelar</button><button className="boton rojo" disabled={ocupado} onClick={() => correr(async () => { await usuarios({ accion: 'quitar_equipo', id: quita.id }); await cargar(); setQuita(null) }, 'Equipo quitado')}>Quitar</button></>}>
      <p><b>{quita.nombre || 'Este equipo'}</b> dejará de entrar con código. Quienes lo usaron tendrán que poner su código otra vez en sus otros equipos.</p><p className="nota">Si se perdió, cambie también el código de {quita.usuarios || 'quienes lo usaban'}. Lo que no se haya enviado desde ese equipo no se podrá recibir.</p></Ventana>}</>
}
function EditarUsuario({ u, cerrar }: { u?: Perfil; cerrar: () => void }) {
  const [ocupado, correr] = useAccion(); const propio = u?.id === yo.id
  const [rol, setRol] = useState<Rol>(u?.rol ?? 'vendedor'); const [per, setPer] = useState<Permiso[]>(u?.permisos ?? BASICOS); const [pin, setPin] = useState('')
  const conCorreo = !!u && !u.email.endsWith('.invalid')
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void correr(async () => {
      const base = { nombre: f.nombre, rol: propio ? 'admin' : rol, permisos: per }
      await usuarios(u ? { accion: 'actualizar', id: u.id, ...base, activo: propio || f.activo === 'on', pin: pin || undefined, password: f.password || undefined } : { accion: 'crear', ...base, pin })
      if (propio && pin && activo) await guardarLlave(yo.id, pin)
      await sincronizar(); cerrar()
    }, 'Usuario guardado')
  }
  return <Ventana titulo={u ? 'Editar usuario' : 'Usuario nuevo'} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" form="f-usr" disabled={ocupado}>Guardar</button></>}>
    <form id="f-usr" className="pila" onSubmit={enviar}><Campo t="Nombre" name="nombre" required defaultValue={u?.nombre} autoComplete="off" />
      <div className="fila" style={{ alignItems: 'end' }}><div className="crece"><Campo t={u?.con_pin ? 'Código nuevo' : 'Código de 4 a 6 números'} name="pin" inputMode="numeric" pattern="[0-9]{4,6}" title="De 4 a 6 números" maxLength={6} required={!u} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} autoComplete="off" placeholder={u?.con_pin ? 'Vacío para no cambiarlo' : ''} /></div><button type="button" className="boton" onClick={() => setPin(alAzar())}><Dices size={18} />Generar</button></div>
      {pin && <p className="nota">Anótelo y entrégueselo a la persona: por seguridad no se podrá ver después.</p>}
      {!propio && <Segmento nombre="Rol" v={rol} set={setRol} op={[['vendedor', 'Vendedor'], ['admin', 'Administrador']]} />}
      {rol === 'admin' ? <p className="suave chico">El administrador puede hacer todo, incluso crear usuarios y cambiar los ajustes.</p>
        : [...new Set(PERMISOS.map((p) => p[2]))].map((g) => <fieldset key={g} className="permisos"><legend>{g}</legend>{PERMISOS.filter((p) => p[2] === g).map(([k, t]) => <label key={k} className="fila"><input type="checkbox" checked={per.includes(k)} onChange={(e) => setPer(e.target.checked ? [...per, k] : per.filter((x) => x !== k))} />{t}</label>)}</fieldset>)}
      {u && !propio && <label className="fila"><input type="checkbox" name="activo" defaultChecked={u.activo} />Puede usar el sistema</label>}
      {conCorreo && u.rol === 'admin' && <Campo t={`Contraseña nueva de ${u.email}`} name="password" type="password" minLength={8} autoComplete="new-password" ayuda="Es la que autoriza equipos. Déjela vacía para no cambiarla" />}</form></Ventana>
}

export function Ajustes() {
  const c = useConfig(); const cargada = useLiveQuery(() => db.kv.get('config')); const [ocupado, correr] = useAccion()
  if (!cargada) return null
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void correr(async () => {
      const { error, status } = await supabase.from('configuracion').update({ ...f, impuesto_pct: Number(f.impuesto_pct) || 0, descuento_max: Number(f.descuento_max) || 0 }).eq('id', 1)
      if (error) throw new Error(status === 0 ? 'Necesita internet para guardar ajustes' : error.message)
      await sincronizar()
    }, 'Ajustes guardados')
  }
  return <><div className="cabeza"><h1>Ajustes</h1></div><form className="pila" style={{ maxWidth: 720 }} onSubmit={enviar}>
    <section className="tarjeta pila"><h2>Datos que salen en la factura</h2><Campo t="Nombre de la empresa" name="empresa" required defaultValue={c.empresa} />
      <div className="rejilla2"><Campo t="Registro fiscal" name="identificacion" defaultValue={c.identificacion} /><Campo t="Teléfono" name="telefono" defaultValue={c.telefono} /></div><div className="rejilla2"><Campo t="Dirección" name="direccion" defaultValue={c.direccion} /><Campo t="Correo" name="correo" type="email" defaultValue={c.correo} /></div><Campo t="Mensaje al pie" name="pie" defaultValue={c.pie} /></section>
    <section className="tarjeta pila"><h2>Dinero</h2><div className="rejilla2"><Campo t="Símbolo de moneda" name="moneda" required maxLength={5} defaultValue={c.moneda} />
      <Campo t="Nombre del impuesto" name="impuesto_nombre" defaultValue={c.impuesto_nombre} /><Campo t="Impuesto %" name="impuesto_pct" type="number" min="0" max="100" step="0.01" defaultValue={c.impuesto_pct} ayuda="Se suma al precio. Use 0 si no cobra impuesto" />
      <Campo t="Descuento máximo del vendedor %" name="descuento_max" type="number" min="0" max="100" step="0.01" defaultValue={c.descuento_max} ayuda="Use 0 para que no pueda dar descuentos" /></div></section>
    <div><button className="boton pri" disabled={ocupado}>Guardar ajustes</button></div>
    <section className="tarjeta pila"><h2>Aplicación Android</h2><p className="suave">Abra este enlace en el teléfono del vendedor para instalarla o actualizarla. Versión {VERSION}.</p><div><a className="boton" href={ENLACE_APK} target="_blank" rel="noreferrer">Descargar aplicación</a></div></section></form></>
}
