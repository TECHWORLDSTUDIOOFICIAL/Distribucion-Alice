import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { db, yo } from '../lib/db'
import { cant, dia, dinero, fecha, METODOS, num, r2, sumarDias } from '../lib/formato'
import { docTabla, imprimir } from '../lib/imprimir'
import { exportar } from '../lib/excel'
import { Barras, Tabla, useAccion, useConfig } from '../ui'

interface Grupo { id: string; nombre: string; n: number; total: number }
export default function Reportes() {
  const cfg = useConfig(); const admin = yo.rol === 'admin'; const hoy = dia(); const [ocupado, correr] = useAccion()
  const [de, setDe] = useState(hoy); const [a, setA] = useState(hoy); const [ven, setVen] = useState(admin ? '' : yo.id)
  const d = useLiveQuery(async () => ({ v: await db.ventas.toArray(), p: await db.pagos.toArray(), u: await db.perfiles.toArray() }))
  if (!d) return null
  const en = (f: string) => dia(f) >= de && dia(f) <= a
  const facturas = d.v.filter((v) => v.tipo === 'factura' && v.estado === 'emitida' && en(v.fecha))
  const ventas = facturas.filter((v) => !ven || v.vendedor_id === ven)
  const total = r2(ventas.reduce((s, v) => s + v.total, 0))
  const agrupar = (f: (m: (id: string, nombre: string, n: number, t: number) => void) => void) => { const m = new Map<string, Grupo>(); f((id, nombre, n, t) => { const x = m.get(id) ?? { id, nombre, n: 0, total: 0 }; x.n += n; x.total += t; m.set(id, x) }); return [...m.values()].sort((x, y) => y.total - x.total) }
  const productos = agrupar((m) => ventas.forEach((v) => v.items.forEach((i) => m(i.producto_id, i.descripcion, i.cantidad, i.total * (1 - v.descuento_pct / 100)))))
  const clientes = agrupar((m) => ventas.forEach((v) => m(v.cliente_id, v.cliente_nombre, 1, v.total)))
  // La caja se cuadra con quien recibió el dinero, no con el vendedor al que se le acredita la venta.
  const caja = d.u.filter((u) => !ven || u.id === ven).map((u) => {
    const con = facturas.filter((v) => v.condicion === 'contado' && v.creado_por === u.id), pag = d.p.filter((p) => !p.anulado && p.creado_por === u.id && en(p.fecha))
    const s = (x: { total?: number; monto?: number }[]) => r2(x.reduce((t, y) => t + (y.total ?? y.monto ?? 0), 0))
    const ef = <T extends { metodo: string }>(x: T[], si: boolean) => x.filter((y) => (y.metodo === 'efectivo') === si)
    return { id: u.id, nombre: u.nombre, contado: s(ef(con, true)), abonos: s(ef(pag, true)), otros: r2(s(ef(con, false)) + s(ef(pag, false))), efectivo: r2(s(ef(con, true)) + s(ef(pag, true))) }
  }).filter((c) => c.efectivo || c.otros)
  const dias = Math.min(Math.round((Date.parse(a) - Date.parse(de)) / 864e5) + 1, 62)
  const base = new Date(`${a}T12:00:00`)
  const serie = Array.from({ length: dias }, (_, i) => { const k = sumarDias(i - dias + 1, base); return { clave: k, corto: fecha(k).slice(0, 5), largo: fecha(k), n: ventas.filter((v) => dia(v.fecha) === k).reduce((s, v) => s + v.total, 0) } })
  const rapidos: [string, string, string][] = [['Hoy', hoy, hoy], ['Ayer', sumarDias(-1), sumarDias(-1)], ['7 días', sumarDias(-6), hoy], ['Este mes', hoy.slice(0, 8) + '01', hoy]]
  const nombre = (id: string) => d.u.find((u) => u.id === id)?.nombre ?? ''
  const excel = () => correr(async () => {
    const pagos = d.p.filter((p) => !p.anulado && en(p.fecha) && (!ven || p.creado_por === ven))
    const num = new Map(d.v.map((v) => [v.id, v]))
    await exportar(`Distribucion-Alice_${de}_${a}.xlsx`, [
      { hoja: 'Facturas', titulos: ['Número', 'Fecha', 'Cliente', 'Vendedor', 'Condición', 'Pago', 'Subtotal', 'Descuento', 'Impuesto', 'Total', 'Saldo'], filas: ventas.map((v) => [v.numero, fecha(v.fecha), v.cliente_nombre, nombre(v.vendedor_id), v.condicion === 'credito' ? 'Crédito' : 'Contado', v.condicion === 'credito' ? '' : METODOS[v.metodo], v.subtotal, v.descuento, v.impuesto, v.total, v.saldo]) },
      { hoja: 'Productos', titulos: ['Producto', 'Cantidad', 'Venta sin impuesto'], filas: productos.map((p) => [p.nombre, p.n, r2(p.total)]) },
      { hoja: 'Clientes', titulos: ['Cliente', 'Facturas', 'Total'], filas: clientes.map((c) => [c.nombre, c.n, r2(c.total)]) },
      { hoja: 'Abonos', titulos: ['Recibo', 'Fecha', 'Cliente', 'Factura', 'Recibió', 'Pago', 'Monto'], filas: pagos.map((p) => [p.numero, fecha(p.fecha), num.get(p.venta_id)?.cliente_nombre ?? '', num.get(p.venta_id)?.numero ?? '', nombre(p.creado_por), METODOS[p.metodo], p.monto]) },
      { hoja: 'Caja', titulos: ['Usuario', 'Contado en efectivo', 'Abonos en efectivo', 'Efectivo a entregar', 'Transferencia y tarjeta'], filas: caja.map((c) => [c.nombre, c.contado, c.abonos, c.efectivo, c.otros]) },
    ])
  })
  return <>
    <div className="cabeza"><h1>{admin ? 'Reportes' : 'Cierre y reportes'}</h1><button className="boton" disabled={ocupado} onClick={excel}><FileSpreadsheet size={18} />Exportar a Excel</button></div>
    <div className="fila envuelve" style={{ marginBottom: 18 }}>{rapidos.map(([t, x, y]) => <button key={t} className="ficha" aria-pressed={de === x && a === y} onClick={() => { setDe(x); setA(y) }}>{t}</button>)}
      <div className="fila"><input className="ent" type="date" aria-label="Desde" value={de} max={a} onChange={(e) => e.target.value && setDe(e.target.value)} /><input className="ent" type="date" aria-label="Hasta" value={a} min={de} onChange={(e) => e.target.value && setA(e.target.value)} /></div>
      {admin && <select className="ent" style={{ width: 'auto' }} aria-label="Vendedor" value={ven} onChange={(e) => setVen(e.target.value)}><option value="">Todos los vendedores</option>{d.u.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>}</div>
    <div className="cifras"><div className="tarjeta cifra"><span className="suave">Ventas</span><b className="num">{dinero(total)}</b><span className="suave chico">{ventas.length} facturas</span></div>
      <div className="tarjeta cifra"><span className="suave">Contado</span><b className="num">{dinero(ventas.filter((v) => v.condicion === 'contado').reduce((s, v) => s + v.total, 0))}</b></div>
      <div className="tarjeta cifra"><span className="suave">Crédito</span><b className="num">{dinero(ventas.filter((v) => v.condicion === 'credito').reduce((s, v) => s + v.total, 0))}</b></div>
      <div className="tarjeta cifra"><span className="suave">Promedio por factura</span><b className="num">{dinero(ventas.length ? r2(total / ventas.length) : 0)}</b></div></div>
    <div className="pila" style={{ gap: 22 }}>
      <section><div className="cabeza" style={{ marginBottom: 10 }}><h2>Cierre de caja</h2><button className="boton" disabled={!caja.length} onClick={() => imprimir(caja.map((c) => docTabla(cfg, 'CIERRE DE CAJA', `${c.nombre} · ${fecha(de)}${a !== de ? ` a ${fecha(a)}` : ''}`, ['Concepto', 'Monto'], [['Contado en efectivo', num(c.contado)], ['Abonos en efectivo', num(c.abonos)], ['Transferencia y tarjeta', num(c.otros)]], `Efectivo a entregar: ${dinero(c.efectivo)}`)).join('<hr><br>'), cfg.papel)}><Printer size={17} />Imprimir cierre</button></div>
        <Tabla filas={caja} clave={(c) => c.id} vacio="No se recibió dinero en este periodo." cols={[{ t: 'Usuario', v: (c) => <span className="fuerte">{c.nombre}</span> }, { t: 'Contado en efectivo', der: true, v: (c) => dinero(c.contado) }, { t: 'Abonos en efectivo', der: true, v: (c) => dinero(c.abonos) }, { t: 'Transferencia y tarjeta', der: true, v: (c) => dinero(c.otros) }, { t: 'Efectivo a entregar', der: true, v: (c) => <b>{dinero(c.efectivo)}</b> }]} /></section>
      {dias > 1 && <section className="tarjeta"><h2>Ventas por día{dias === 62 && ' (últimos 62 días del periodo)'}</h2><Barras datos={serie} valor={dinero} /></section>}
      <div className="dos"><section><h2 style={{ marginBottom: 10 }}>Productos más vendidos</h2><Tabla filas={productos} clave={(p) => p.id} vacio="Sin ventas en este periodo." cols={[{ t: 'Producto', v: (p) => <span className="fuerte">{p.nombre}</span> }, { t: 'Cantidad', der: true, v: (p) => cant(r2(p.n)) }, { t: 'Venta sin impuesto', der: true, v: (p) => dinero(r2(p.total)) }]} /></section>
        <section><h2 style={{ marginBottom: 10 }}>Clientes</h2><Tabla filas={clientes} clave={(c) => c.id} vacio="Sin ventas en este periodo." cols={[{ t: 'Cliente', v: (c) => <span className="fuerte">{c.nombre}</span> }, { t: 'Total', der: true, v: (c) => dinero(r2(c.total)) }]} /></section></div>
    </div>
    <p className="suave chico" style={{ marginTop: 14 }}>Este equipo guarda {admin ? 'los últimos 12 meses' : 'los últimos 60 días'} de ventas.</p>
  </>
}
