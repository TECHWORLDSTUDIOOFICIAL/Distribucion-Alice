import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Pencil, Plus, Printer, UserPlus } from 'lucide-react'
import { db, puede, type Cliente, type Ruta } from '../lib/db'
import { guardarCliente, sincronizar } from '../lib/sync'
import { supabase } from '../lib/supabase'
import { coincide, dia, DIAS, dinero, fecha, num } from '../lib/formato'
import { docTabla, imprimir } from '../lib/imprimir'
import { avisar, Buscar, Campo, PlacaEstado, Segmento, Tabla, useAccion, useConfig, Vacio, Ventana } from '../ui'
import { BotonExportar, BotonImportar } from './Excel'

export default function Clientes() {
  const admin = puede('limites')
  const [ver, setVer] = useState<'clientes' | 'rutas'>('clientes'); const [q, setQ] = useState(''); const [ruta, setRuta] = useState('')
  const [edita, setEdita] = useState<Cliente | 'nuevo' | null>(null); const [er, setEr] = useState<Ruta | 'nueva' | null>(null); const [ficha, setFicha] = useState('')
  const d = useLiveQuery(async () => ({ c: await db.clientes.toArray(), r: await db.rutas.toArray(), v: await db.ventas.filter((v) => v.tipo === 'factura' && v.estado === 'emitida' && v.saldo !== 0).toArray() }))
  if (!d) return null
  const saldo = new Map<string, number>(); d.v.forEach((v) => saldo.set(v.cliente_id, (saldo.get(v.cliente_id) ?? 0) + v.saldo))
  const nr = (id: string | null) => d.r.find((r) => r.id === id)?.nombre ?? 'Sin ruta'
  const l = d.c.filter((c) => (admin || c.activo) && (!ruta || c.ruta_id === ruta) && coincide(q, c.nombre, c.telefono, c.identificacion, c.direccion)).sort((a, b) => a.nombre.localeCompare(b.nombre))
  return <>
    <div className="cabeza"><h1>Clientes</h1><div className="fila envuelve">{admin && <Segmento nombre="Vista" v={ver} set={setVer} op={[['clientes', 'Clientes'], ['rutas', 'Rutas']]} />}
      {ver === 'clientes' && <>{admin && <BotonImportar clase="clientes" />}<BotonExportar modulo="clientes" /></>}{ver === 'clientes' ? (puede('clientes') || admin) && <button className="boton pri" onClick={() => setEdita('nuevo')}><UserPlus size={18} />Cliente nuevo</button> : <button className="boton pri" onClick={() => setEr('nueva')}><Plus size={18} />Ruta nueva</button>}</div></div>
    {ver === 'clientes' ? <>
      <div className="fila envuelve" style={{ marginBottom: 14 }}><Buscar q={q} set={setQ} t="Buscar cliente" />{d.r.length > 0 && <select className="ent" style={{ width: 'auto' }} aria-label="Ruta" value={ruta} onChange={(e) => setRuta(e.target.value)}><option value="">Todas las rutas</option>{d.r.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select>}</div>
      <Tabla filas={l} clave={(c) => c.id} abrir={(c) => setFicha(c.id)} vacio={d.c.length ? 'Ningún cliente coincide.' : 'Todavía no hay clientes.'} cols={[
        { t: 'Cliente', v: (c) => <span className="fuerte">{c.nombre}{!c.activo && <span className="placa" style={{ marginLeft: 8 }}>Inactivo</span>}</span> }, { t: 'Teléfono', v: (c) => c.telefono || '—' }, { t: 'Ruta', v: (c) => nr(c.ruta_id) },
        { t: 'Límite de crédito', der: true, v: (c) => dinero(c.limite_credito) }, { t: 'Debe', der: true, v: (c) => <b>{dinero(saldo.get(c.id) ?? 0)}</b> }]} />
    </> : <Tabla filas={d.r} clave={(r) => r.id} abrir={setEr} vacio="Cree una ruta para agrupar clientes por día de visita." cols={[
      { t: 'Ruta', v: (r) => <span className="fuerte">{r.nombre}{!r.activo && <span className="placa" style={{ marginLeft: 8 }}>Inactiva</span>}</span> }, { t: 'Días', v: (r) => DIAS.filter(([k]) => r.dias.split(',').includes(k)).map(([, t]) => t).join(', ') || 'Sin días' }, { t: 'Clientes', der: true, v: (r) => d.c.filter((c) => c.activo && c.ruta_id === r.id).length }]} />}
    {ficha && !edita && <Ficha id={ficha} cerrar={() => setFicha('')} editar={setEdita} />}
    {edita && <EditarCliente cliente={edita === 'nuevo' ? undefined : edita} cerrar={() => setEdita(null)} listo={() => setEdita(null)} />}
    {er && <EditarRuta ruta={er === 'nueva' ? undefined : er} cerrar={() => setEr(null)} />}
  </>
}

function Ficha({ id, cerrar, editar }: { id: string; cerrar: () => void; editar: (c: Cliente) => void }) {
  const cfg = useConfig()
  const d = useLiveQuery(async () => ({ c: await db.clientes.get(id), v: (await db.ventas.where('cliente_id').equals(id).toArray()).filter((v) => v.tipo === 'factura').sort((a, b) => b.fecha.localeCompare(a.fecha)) }), [id])
  if (!d?.c) return null
  const { c, v } = d; const abiertas = v.filter((x) => x.estado === 'emitida' && x.saldo > 0); const debe = abiertas.reduce((s, x) => s + x.saldo, 0)
  return <Ventana titulo={c.nombre} cerrar={cerrar} pie={<>{(puede('clientes') || puede('limites')) && <button className="boton" onClick={() => editar(c)}><Pencil size={17} />Editar</button>}
    <button className="boton" onClick={() => imprimir(docTabla(cfg, 'ESTADO DE CUENTA', `${c.nombre} · ${fecha(dia())}`, ['Factura', 'Vence', 'Saldo'], abiertas.map((x) => [x.numero, x.vence ? fecha(x.vence) : '', num(x.saldo)]), `Total: ${dinero(debe)}`), cfg)}><Printer size={17} />Estado de cuenta</button>{(puede('facturar') || puede('preventa')) && <Link className="boton pri" to={`/vender?cliente=${c.id}`}>Vender</Link>}</>}>
    <div className="rejilla2 fija"><div><span className="suave chico">Debe</span><div className="fuerte num">{dinero(debe)}</div></div><div><span className="suave chico">Crédito disponible</span><div className="num">{dinero(Math.max(0, c.limite_credito - debe))}</div></div>
      <div><span className="suave chico">Teléfono</span><div>{c.telefono ? <a href={`tel:${c.telefono}`}>{c.telefono}</a> : '—'}</div></div><div><span className="suave chico">Dirección</span><div>{c.direccion || '—'}</div></div></div>
    <h2>Últimas facturas</h2>{v.length ? <div className="lista">{v.slice(0, 15).map((x) => <Link key={x.id} to={`/ventas?doc=${x.id}`}><span className="crece"><span className="fuerte num">{x.numero}</span><br /><span className="suave chico">{fecha(x.fecha)}</span></span><PlacaEstado v={x} /><b className="num">{dinero(x.total)}</b></Link>)}</div> : <Vacio>Sin compras registradas.</Vacio>}
  </Ventana>
}

export function EditarCliente({ cliente, cerrar, listo }: { cliente?: Cliente; cerrar: () => void; listo: (c: Cliente) => void }) {
  const admin = puede('limites'); const [ocupado, correr] = useAccion()
  const rutas = useLiveQuery(() => db.rutas.toArray(), [])
  if (!rutas) return null
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void correr(async () => {
      const c: Cliente = { id: cliente?.id ?? crypto.randomUUID(), nombre: f.nombre.trim(), identificacion: f.identificacion.trim(), telefono: f.telefono.trim(), direccion: f.direccion.trim(), ruta_id: f.ruta_id || null,
        limite_credito: admin ? Number(f.limite) || 0 : cliente?.limite_credito ?? 0, dias_credito: admin ? Number(f.dias) || 0 : cliente?.dias_credito ?? 0, activo: admin && cliente ? f.activo === 'on' : cliente?.activo ?? true }
      if (!c.nombre) throw new Error('Escriba el nombre del cliente')
      await guardarCliente(c); listo(c)
    }, 'Cliente guardado')
  }
  return <Ventana titulo={cliente ? 'Editar cliente' : 'Cliente nuevo'} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" form="f-cliente" disabled={ocupado}>Guardar</button></>}>
    <form id="f-cliente" className="pila" onSubmit={enviar}>
      <Campo t="Nombre o negocio" name="nombre" required autoFocus defaultValue={cliente?.nombre} />
      <div className="rejilla2"><Campo t="Teléfono" name="telefono" type="tel" defaultValue={cliente?.telefono} ayuda="Con código de país (+) abre WhatsApp directo" /><Campo t="Identificación" name="identificacion" defaultValue={cliente?.identificacion} ayuda="Cédula o registro fiscal" /></div>
      <Campo t="Dirección" name="direccion" defaultValue={cliente?.direccion} />
      <Campo t="Ruta"><select className="ent" name="ruta_id" defaultValue={cliente?.ruta_id ?? ''}><option value="">Sin ruta</option>{rutas.filter((r) => r.activo || r.id === cliente?.ruta_id).map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></Campo>
      {admin ? <div className="rejilla2 fija"><Campo t="Límite de crédito" name="limite" type="number" min="0" step="0.01" defaultValue={cliente?.limite_credito ?? 0} /><Campo t="Días de crédito" name="dias" type="number" min="0" max="365" defaultValue={cliente?.dias_credito ?? 0} /></div>
        : !cliente && <div className="nota info">El administrador asigna el crédito. Mientras tanto puede venderle de contado.</div>}
      {admin && cliente && <label className="fila"><input type="checkbox" name="activo" defaultChecked={cliente.activo} />Cliente activo</label>}
    </form></Ventana>
}

function EditarRuta({ ruta, cerrar }: { ruta?: Ruta; cerrar: () => void }) {
  const [ocupado, correr] = useAccion(); const [dias, setDias] = useState<string[]>(ruta?.dias.split(',').filter(Boolean) ?? []); const [nombre, setNombre] = useState(ruta?.nombre ?? ''); const [activo, setActivo] = useState(ruta?.activo ?? true)
  const guardar = () => correr(async () => {
    const f = { nombre: nombre.trim(), dias: dias.join(','), activo }
    const { error, status } = ruta ? await supabase.from('rutas').update(f).eq('id', ruta.id) : await supabase.from('rutas').insert(f)
    if (error) throw new Error(status === 0 ? 'Necesita internet para guardar rutas' : error.message)
    await sincronizar(); avisar('Ruta guardada'); cerrar()
  })
  return <Ventana titulo={ruta ? 'Editar ruta' : 'Ruta nueva'} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" disabled={ocupado || !nombre.trim()} onClick={guardar}>Guardar</button></>}>
    <Campo t="Nombre" value={nombre} autoFocus onChange={(e) => setNombre(e.target.value)} />
    <div className="campo">Días de visita<div className="fila envuelve">{DIAS.map(([k, t]) => <button type="button" key={k} className="ficha" aria-pressed={dias.includes(k)} onClick={() => setDias(dias.includes(k) ? dias.filter((x) => x !== k) : [...dias, k])}>{t}</button>)}</div></div>
    {ruta && <label className="fila"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />Ruta activa</label>}
  </Ventana>
}
