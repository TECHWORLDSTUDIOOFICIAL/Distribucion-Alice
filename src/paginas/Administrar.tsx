import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { UserPlus } from 'lucide-react'
import { db, yo, type Perfil } from '../lib/db'
import { sincronizar } from '../lib/sync'
import { supabase, usuarios } from '../lib/supabase'
import { ENLACE_APK, VERSION } from '../lib/nativo'
import { Campo, Tabla, useAccion, useConfig, Ventana } from '../ui'

export function Usuarios() {
  const l = useLiveQuery(() => db.perfiles.toArray(), []); const [ed, setEd] = useState<Perfil | 'nuevo' | null>(null)
  if (!l) return null
  return <><div className="cabeza"><h1>Usuarios</h1><button className="boton pri" onClick={() => setEd('nuevo')}><UserPlus size={18} />Usuario nuevo</button></div>
    <Tabla filas={l} clave={(u) => u.id} abrir={setEd} vacio="Sin usuarios." cols={[{ t: 'Nombre', v: (u) => <span className="fuerte">{u.nombre}</span> }, { t: 'Correo', v: (u) => u.email }, { t: 'Rol', v: (u) => u.rol === 'admin' ? 'Administrador' : 'Vendedor' }, { t: 'Acceso', v: (u) => <span className={`placa ${u.activo ? 'verde' : 'rojo'}`}>{u.activo ? 'Activo' : 'Desactivado'}</span> }]} />
    {ed && <EditarUsuario u={ed === 'nuevo' ? undefined : ed} cerrar={() => setEd(null)} />}</>
}
function EditarUsuario({ u, cerrar }: { u?: Perfil; cerrar: () => void }) {
  const [ocupado, correr] = useAccion(); const propio = u?.id === yo.id
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void correr(async () => {
      await usuarios(u ? { accion: 'actualizar', id: u.id, nombre: f.nombre, rol: propio ? 'admin' : f.rol, activo: propio || f.activo === 'on', password: f.password || undefined } : { accion: 'crear', nombre: f.nombre, email: f.email, rol: f.rol, password: f.password })
      await sincronizar(); cerrar()
    }, 'Usuario guardado')
  }
  return <Ventana titulo={u ? 'Editar usuario' : 'Usuario nuevo'} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" form="f-usr" disabled={ocupado}>Guardar</button></>}>
    <form id="f-usr" className="pila" onSubmit={enviar}><Campo t="Nombre" name="nombre" required defaultValue={u?.nombre} /><Campo t="Correo" name="email" type="email" required disabled={!!u} defaultValue={u?.email} autoComplete="off" />
      <Campo t={u ? 'Contraseña nueva' : 'Contraseña'} name="password" type="text" minLength={8} required={!u} autoComplete="new-password" ayuda={u ? 'Déjela vacía para no cambiarla' : 'Mínimo 8 caracteres'} />
      {!propio && <Campo t="Rol"><select className="ent" name="rol" defaultValue={u?.rol ?? 'vendedor'}><option value="vendedor">Vendedor</option><option value="admin">Administrador</option></select></Campo>}
      {u && !propio && <label className="fila"><input type="checkbox" name="activo" defaultChecked={u.activo} />Puede usar el sistema</label>}</form></Ventana>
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
      <div className="rejilla2"><Campo t="Registro fiscal" name="identificacion" defaultValue={c.identificacion} /><Campo t="Teléfono" name="telefono" defaultValue={c.telefono} /></div><Campo t="Dirección" name="direccion" defaultValue={c.direccion} /><Campo t="Mensaje al pie" name="pie" defaultValue={c.pie} /></section>
    <section className="tarjeta pila"><h2>Dinero</h2><div className="rejilla2"><Campo t="Símbolo de moneda" name="moneda" required maxLength={5} defaultValue={c.moneda} />
      <Campo t="Nombre del impuesto" name="impuesto_nombre" defaultValue={c.impuesto_nombre} /><Campo t="Impuesto %" name="impuesto_pct" type="number" min="0" max="100" step="0.01" defaultValue={c.impuesto_pct} ayuda="Se suma al precio. Use 0 si no cobra impuesto" />
      <Campo t="Descuento máximo del vendedor %" name="descuento_max" type="number" min="0" max="100" step="0.01" defaultValue={c.descuento_max} ayuda="Use 0 para que no pueda dar descuentos" /></div></section>
    <div><button className="boton pri" disabled={ocupado}>Guardar ajustes</button></div>
    <section className="tarjeta pila"><h2>Aplicación Android</h2><p className="suave">Abra este enlace en el teléfono del vendedor para instalarla o actualizarla. Versión {VERSION}.</p><div><a className="boton" href={ENLACE_APK} target="_blank" rel="noreferrer">Descargar aplicación</a></div></section></form></>
}
