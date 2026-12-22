import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronRight, CircleAlert, Package, ShoppingCart } from 'lucide-react'
import { db, yo, puede, veTodo } from '../lib/db'
import { cant, dia, dinero, fecha, sumarDias } from '../lib/formato'
import { Barras, Vacio, vencida } from '../ui'

export default function Inicio() {
  const admin = veTodo(), vende = puede('facturar') || puede('preventa')
  const d = useLiveQuery(async () => {
    const [ventas, productos, clientes, rutas, pagos] = await Promise.all([db.ventas.toArray(), db.productos.toArray(), db.clientes.toArray(), db.rutas.toArray(), db.pagos.toArray()])
    return { ventas, productos, clientes, rutas, pagos }
  })
  if (!d) return null
  const hoy = dia(), mes = hoy.slice(0, 7)
  const facturas = d.ventas.filter((v) => v.tipo === 'factura' && v.estado === 'emitida')
  const mias = admin ? facturas : facturas.filter((v) => v.vendedor_id === yo.id)
  const deHoy = mias.filter((v) => dia(v.fecha) === hoy)
  const cobrar = facturas.filter((v) => v.saldo > 0)
  const suma = (a: { total: number }[]) => a.reduce((s, v) => s + v.total, 0)
  const pedidos = d.ventas.filter((v) => v.tipo === 'pedido' && (admin || v.vendedor_id === yo.id))
  const alertas = facturas.filter((v) => v.alerta)
  const bajos = d.productos.filter((p) => p.activo && p.stock <= p.stock_min).sort((a, b) => a.stock - b.stock)
  const cobradoHoy = d.pagos.filter((p) => !p.anulado && dia(p.fecha) === hoy && (admin || p.creado_por === yo.id)).reduce((s, p) => s + p.monto, 0)
  const porDia = new Map<string, number>()
  mias.forEach((v) => porDia.set(dia(v.fecha), (porDia.get(dia(v.fecha)) ?? 0) + v.total))
  const serie = Array.from({ length: 14 }, (_, i) => { const k = sumarDias(i - 13); return { clave: k, corto: fecha(k).slice(0, 5), largo: fecha(k), n: porDia.get(k) ?? 0 } })
  const rutasHoy = d.rutas.filter((r) => r.activo && r.dias.split(',').includes(String(new Date().getDay())))
  const visitas = d.clientes.filter((c) => c.activo && rutasHoy.some((r) => r.id === c.ruta_id))
  const atendidos = new Set(d.ventas.filter((v) => dia(v.fecha) === hoy && v.estado !== 'anulado').map((v) => v.cliente_id))

  return <>
    <div className="cabeza"><div><h1>Hola, {yo.nombre.split(' ')[0]}</h1><p className="suave">{new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      {vende && <Link className="boton pri" to="/vender"><ShoppingCart size={18} />Nueva venta</Link>}</div>
    <div className="cifras">
      <Link to="/ventas" className="tarjeta cifra"><span className="suave">Ventas de hoy</span><b className="num">{dinero(suma(deHoy))}</b><span className="suave chico">{deHoy.length} facturas</span></Link>
      <Link to="/reportes" className="tarjeta cifra"><span className="suave">Ventas del mes</span><b className="num">{dinero(suma(mias.filter((v) => dia(v.fecha).startsWith(mes))))}</b><span className="suave chico">Cobrado hoy en crédito: {dinero(cobradoHoy)}</span></Link>
      <Link to="/cobros" className="tarjeta cifra"><span className="suave">Por cobrar</span><b className="num">{dinero(cobrar.reduce((s, v) => s + v.saldo, 0))}</b><span className="suave chico">{cobrar.filter(vencida).length} facturas vencidas</span></Link>
      <Link to="/ventas?ver=pedido" className="tarjeta cifra"><span className="suave">Preventa abierta</span><b className="num">{pedidos.filter((p) => p.estado === 'pendiente' || p.estado === 'aprobado').length}</b><span className="suave chico">{pedidos.filter((p) => p.estado === 'pendiente').length} por aprobar</span></Link>
    </div>
    <div className="dos">
      <div className="pila">
        {rutasHoy.length > 0 && <section className="tarjeta"><div className="fila entre"><h2>Ruta de hoy: {rutasHoy.map((r) => r.nombre).join(', ')}</h2><span className="suave">{visitas.filter((c) => atendidos.has(c.id)).length} de {visitas.length}</span></div>
          <div className="lista">{visitas.slice(0, 30).map((c) => <Link key={c.id} to={vende ? `/vender?cliente=${c.id}` : '/clientes'}><span className="crece"><span className="fuerte">{c.nombre}</span><br /><span className="suave chico">{c.direccion || 'Sin dirección'}</span></span>
            {atendidos.has(c.id) ? <span className="placa verde"><Check size={13} />Atendido</span> : <ChevronRight size={18} className="suave" />}</Link>)}</div></section>}
        <section className="tarjeta"><h2>Ventas de los últimos 14 días</h2><Barras datos={serie} valor={dinero} /></section>
      </div>
      <div className="pila">
        {puede('anular') && alertas.length > 0 && <section className="tarjeta"><h2 className="fila"><CircleAlert size={18} color="var(--rojo)" />Facturas por revisar</h2>
          <div className="lista">{alertas.slice(0, 6).map((v) => <Link key={v.id} to={`/ventas?doc=${v.id}`}><span className="crece"><span className="fuerte">{v.numero}</span> · {v.cliente_nombre}<br /><span className="chico" style={{ color: 'var(--rojo)' }}>{v.alerta}</span></span><ChevronRight size={18} /></Link>)}</div></section>}
        <section className="tarjeta"><h2>Inventario bajo</h2>{bajos.length ? <div className="lista">{bajos.slice(0, 8).map((p) => <Link key={p.id} to={`/inventario?q=${encodeURIComponent(p.codigo)}`}><span className="crece">{p.nombre}</span>
          <span className={`placa ${p.stock <= 0 ? 'rojo' : 'ambar'}`}>{cant(p.stock)} {p.unidad}</span></Link>)}</div> : <Vacio><Package size={26} />{d.productos.length ? 'Todos los productos están sobre su mínimo.' : 'Todavía no hay productos.'}{puede('inventario') && !d.productos.length && <Link className="boton" to="/inventario">Agregar productos</Link>}</Vacio>}</section>
      </div>
    </div>
  </>
}
