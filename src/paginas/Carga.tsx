import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Printer } from 'lucide-react'
import { db } from '../lib/db'
import { cant, dia, dinero, fecha } from '../lib/formato'
import { docTabla, imprimir } from '../lib/imprimir'
import { Tabla, useConfig } from '../ui'

export default function Carga() {
  const cfg = useConfig(); const [ven, setVen] = useState(''); const [ruta, setRuta] = useState('')
  const d = useLiveQuery(async () => ({ v: await db.ventas.filter((v) => v.tipo === 'pedido' && v.estado === 'aprobado').toArray(), p: new Map((await db.productos.toArray()).map((x) => [x.id, x])), u: await db.perfiles.toArray(), r: await db.rutas.toArray(), c: new Map((await db.clientes.toArray()).map((x) => [x.id, x])) }))
  if (!d) return null
  const pedidos = d.v.filter((v) => (!ven || v.vendedor_id === ven) && (!ruta || d.c.get(v.cliente_id)?.ruta_id === ruta))
  const m = new Map<string, { id: string; nombre: string; unidad: string; n: number; stock: number }>()
  pedidos.forEach((v) => v.items.forEach((i) => { const x = m.get(i.producto_id) ?? { id: i.producto_id, nombre: i.descripcion, unidad: i.unidad, n: 0, stock: d.p.get(i.producto_id)?.stock ?? 0 }; x.n += i.cantidad; m.set(i.producto_id, x) }))
  const l = [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre))
  return <>
    <div className="cabeza"><div><h1>Carga de ruta</h1><p className="suave">Productos que deben salir para entregar los pedidos aprobados</p></div>
      <button className="boton pri" disabled={!l.length} onClick={() => imprimir(docTabla(cfg, 'HOJA DE CARGA', `${fecha(dia())} · ${pedidos.length} pedidos`, ['Producto', 'Cantidad'], l.map((x) => [x.nombre, `${cant(x.n)} ${x.unidad}`]), 'Pedidos: ' + pedidos.map((p) => p.numero).join(', ')), cfg.papel)}><Printer size={18} />Imprimir hoja</button></div>
    <div className="fila envuelve" style={{ marginBottom: 14 }}><select className="ent" style={{ width: 'auto' }} aria-label="Vendedor" value={ven} onChange={(e) => setVen(e.target.value)}><option value="">Todos los vendedores</option>{d.u.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
      <select className="ent" style={{ width: 'auto' }} aria-label="Ruta" value={ruta} onChange={(e) => setRuta(e.target.value)}><option value="">Todas las rutas</option>{d.r.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></div>
    <div className="dos">
      <Tabla filas={l} clave={(x) => x.id} vacio="No hay pedidos aprobados por entregar." cols={[{ t: 'Producto', v: (x) => <span className="fuerte">{x.nombre}</span> }, { t: 'Cargar', der: true, v: (x) => <b>{cant(x.n)} {x.unidad}</b> }, { t: 'En bodega', der: true, v: (x) => <span className={`placa ${x.stock < x.n ? 'rojo' : 'verde'}`}>{x.stock < x.n ? `Faltan ${cant(x.n - x.stock)}` : cant(x.stock)}</span> }]} />
      <section className="tarjeta"><h2>Pedidos por entregar</h2><div className="lista">{pedidos.map((p) => <Link key={p.id} to={`/ventas?ver=pedido&doc=${p.id}`}><span className="crece"><span className="fuerte">{p.cliente_nombre}</span><br /><span className="suave chico">{p.numero}</span></span><b className="num">{dinero(p.total)}</b></Link>)}</div>{!pedidos.length && <p className="suave" style={{ marginTop: 8 }}>Apruebe pedidos en Ventas, pestaña Preventa.</p>}</section>
    </div></>
}
