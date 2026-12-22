import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Printer } from 'lucide-react'
import { db, yo } from '../lib/db'
import { cant, dia, dinero, fecha, num, r2, sumarDias } from '../lib/formato'
import { docTabla, imprimir } from '../lib/imprimir'
import { cierre, pagosDe, porCliente, porDia, porProducto, suma, ventasDe } from '../lib/informes'
import { Barras, Tabla, useConfig, Vacio } from '../ui'
import { BotonExportar, ElegirPeriodo } from './Excel'

export default function Reportes() {
  const cfg = useConfig(); const admin = yo.rol === 'admin'
  const [[de, a], setR] = useState([dia(), dia()]); const [ven, setVen] = useState(admin ? '' : yo.id)
  const d = useLiveQuery(async () => {
    try { const [v, p, u] = await Promise.all([ventasDe(de, a), pagosDe(de, a), db.perfiles.toArray()]); return { clave: de + a, v, p, u, error: '' } }
    catch (e) { return { clave: de + a, v: [], p: [], u: await db.perfiles.toArray(), error: (e as Error).message } }
  }, [de, a])
  const cabeza = <><div className="cabeza"><h1>{admin ? 'Reportes' : 'Cierre y reportes'}</h1><BotonExportar modulo="general" /></div>
    <div className="pila" style={{ marginBottom: 18 }}><ElegirPeriodo de={de} a={a} set={(x, y) => setR([x, y])} />
      {admin && <select className="ent" style={{ width: 'auto', justifySelf: 'start' }} aria-label="Vendedor" value={ven} onChange={(e) => setVen(e.target.value)}><option value="">Todos los vendedores</option>{d?.u.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>}</div></>
  // Mientras llega un periodo nuevo no se muestran las cifras del anterior.
  if (!d || d.clave !== de + a) return <>{cabeza}<div className="tarjeta"><Vacio>Cargando…</Vacio></div></>
  if (d.error) return <>{cabeza}<div className="nota malo">{d.error}</div></>
  const ventas = d.v.filter((v) => v.tipo === 'factura' && v.estado === 'emitida' && (!ven || v.vendedor_id === ven))
  const total = suma(ventas, (v) => v.total), productos = porProducto(ventas), clientes = porCliente(ventas), caja = cierre(d.v, d.p, d.u, ven)
  const dias = Math.round((Date.parse(a) - Date.parse(de)) / 864e5) + 1, base = new Date(`${a}T12:00:00`), dd = new Map(porDia(ventas).map((g) => [g.id, g.total]))
  // Más de dos meses se resume por mes para que las barras se puedan leer.
  const mensual = dias > 62; const meses = new Map<string, number>()
  if (mensual) { for (let m = de.slice(0, 7); m <= a.slice(0, 7); m = Number(m.slice(5)) === 12 ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, '0')}`) meses.set(m, 0); dd.forEach((n, k) => meses.set(k.slice(0, 7), r2((meses.get(k.slice(0, 7)) ?? 0) + n))) }
  const serie = mensual ? [...meses].map(([k, n]) => ({ clave: k, corto: `${k.slice(5)}/${k.slice(2, 4)}`, largo: new Date(`${k}-02T12:00:00`).toLocaleDateString('es', { month: 'long', year: 'numeric' }), n }))
    : Array.from({ length: dias }, (_, i) => { const k = sumarDias(i - dias + 1, base); return { clave: k, corto: fecha(k).slice(0, 5), largo: fecha(k), n: dd.get(k) ?? 0 } })
  return <>{cabeza}
    <div className="cifras"><div className="tarjeta cifra"><span className="suave">Ventas</span><b className="num">{dinero(total)}</b><span className="suave chico">{ventas.length} facturas</span></div>
      <div className="tarjeta cifra"><span className="suave">Contado</span><b className="num">{dinero(suma(ventas.filter((v) => v.condicion === 'contado'), (v) => v.total))}</b></div>
      <div className="tarjeta cifra"><span className="suave">Crédito</span><b className="num">{dinero(suma(ventas.filter((v) => v.condicion === 'credito'), (v) => v.total))}</b></div>
      <div className="tarjeta cifra"><span className="suave">Promedio por factura</span><b className="num">{dinero(ventas.length ? r2(total / ventas.length) : 0)}</b></div></div>
    <div className="pila" style={{ gap: 22 }}>
      <section><div className="cabeza" style={{ marginBottom: 10 }}><h2>Cierre de caja</h2><button className="boton" disabled={!caja.length} onClick={() => imprimir(caja.map((c) => docTabla(cfg, 'CIERRE DE CAJA', `${c.nombre} · ${fecha(de)}${a !== de ? ` a ${fecha(a)}` : ''}`, ['Concepto', 'Monto'], [['Contado en efectivo', num(c.contado)], ['Abonos en efectivo', num(c.abonos)], ['Transferencia', num(c.transferencia)], ['Tarjeta', num(c.tarjeta)]], `Efectivo a entregar: ${dinero(c.efectivo)}`)).join('<hr><br>'), cfg)}><Printer size={17} />Imprimir cierre</button></div>
        <Tabla filas={caja} clave={(c) => c.id} vacio="No se recibió dinero en este periodo." cols={[{ t: 'Usuario', v: (c) => <span className="fuerte">{c.nombre}</span> }, { t: 'Contado en efectivo', der: true, v: (c) => dinero(c.contado) }, { t: 'Abonos en efectivo', der: true, v: (c) => dinero(c.abonos) }, { t: 'Transferencia y tarjeta', der: true, v: (c) => dinero(c.otros) }, { t: 'Efectivo a entregar', der: true, v: (c) => <b>{dinero(c.efectivo)}</b> }]} /></section>
      {serie.length > 1 && <section className="tarjeta"><h2>Ventas por {mensual ? 'mes' : 'día'}</h2><Barras datos={serie} valor={dinero} /></section>}
      <div className="dos"><section><h2 style={{ marginBottom: 10 }}>Productos más vendidos</h2><Tabla filas={productos} clave={(p) => p.id} vacio="Sin ventas en este periodo." cols={[{ t: 'Producto', v: (p) => <span className="fuerte">{p.nombre}</span> }, { t: 'Cantidad', der: true, v: (p) => cant(p.n) }, { t: 'Venta sin impuesto', der: true, v: (p) => dinero(p.total) }]} /></section>
        <section><h2 style={{ marginBottom: 10 }}>Clientes</h2><Tabla filas={clientes} clave={(c) => c.id} vacio="Sin ventas en este periodo." cols={[{ t: 'Cliente', v: (c) => <span className="fuerte">{c.nombre}</span> }, { t: 'Total', der: true, v: (c) => dinero(c.total) }]} /></section></div>
    </div></>
}
