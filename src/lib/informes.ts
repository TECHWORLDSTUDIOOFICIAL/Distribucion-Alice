import { db, puede, veTodo, yo, type Pago, type Perfil, type Venta } from './db'
import { supabase } from './supabase'
import { COLS_PAGO, COLS_VENTA, diasLocales, todo } from './sync'
import { cant, dia, fecha, METODOS, r2, sumarDias } from './formato'
import { exportar, type Celda, type Hoja } from './excel'

// ---------- Periodos ----------
export type Periodo = 'hoy' | 'ayer' | 'semana' | 'mes' | 'anio' | 'otro'
export const PERIODOS: readonly (readonly [Periodo, string])[] = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['anio', 'Este año'], ['otro', 'Personalizado']]
export function rango(p: Exclude<Periodo, 'otro'>): [string, string] {
  const hoy = dia()
  if (p === 'ayer') return [sumarDias(-1), sumarDias(-1)]
  if (p === 'semana') return [sumarDias(-((new Date().getDay() + 6) % 7)), hoy] // desde el lunes
  return [p === 'hoy' ? hoy : p === 'mes' ? `${hoy.slice(0, 8)}01` : `${hoy.slice(0, 5)}01-01`, hoy]
}
/** Lo anterior a este límite no está en el equipo: hay que pedirlo al servidor. */
export const fueraDelEquipo = (de: string) => de < sumarDias(1 - diasLocales())

const limites = (de: string, a: string) => [new Date(`${de}T00:00:00`).toISOString(), new Date(`${a}T23:59:59.999`).toISOString()] as const
async function enLinea<T>(f: () => Promise<T>): Promise<T> {
  try { return await f() } catch { throw new Error('Para este periodo necesita internet: es anterior a lo guardado en este equipo') }
}
export async function ventasDe(de: string, a: string): Promise<Venta[]> {
  const [i, f] = limites(de, a)
  const local = (await db.ventas.toArray()).filter((v) => dia(v.fecha) >= de && dia(v.fecha) <= a)
  if (!fueraDelEquipo(de)) return local
  const r = await enLinea(() => todo<Venta>(() => supabase.from('ventas').select(COLS_VENTA).gte('fecha', i).lte('fecha', f).order('id')))
  const ids = new Set(r.map((v) => v.id))
  return [...r, ...local.filter((v) => v.envio && !ids.has(v.id))]
}
export async function pagosDe(de: string, a: string): Promise<Pago[]> {
  if (!fueraDelEquipo(de)) return (await db.pagos.toArray()).filter((p) => dia(p.fecha) >= de && dia(p.fecha) <= a)
  const [i, f] = limites(de, a)
  const r = await enLinea(() => todo<Pago>(() => supabase.from('pagos').select(COLS_PAGO).gte('fecha', i).lte('fecha', f).order('id')))
  const ids = new Set(r.map((p) => p.id))
  return [...r, ...(await db.pagos.toArray()).filter((p) => p.envio && !ids.has(p.id) && dia(p.fecha) >= de && dia(p.fecha) <= a)]
}

// ---------- Cálculos compartidos por la pantalla y el Excel ----------
export interface Grupo { id: string; nombre: string; n: number; total: number }
function agrupar(f: (m: (id: string, nombre: string, n: number, t: number) => void) => void): Grupo[] {
  const m = new Map<string, Grupo>()
  f((id, nombre, n, t) => { const x = m.get(id) ?? { id, nombre, n: 0, total: 0 }; x.n += n; x.total += t; m.set(id, x) })
  return [...m.values()].map((x) => ({ ...x, n: Math.round(x.n * 1000) / 1000, total: r2(x.total) })).sort((a, b) => b.total - a.total)
}
export const porProducto = (v: Venta[]) => agrupar((m) => v.forEach((x) => x.items.forEach((i) => m(i.producto_id, i.descripcion, i.cantidad, i.total * (1 - x.descuento_pct / 100)))))
export const porCliente = (v: Venta[]) => agrupar((m) => v.forEach((x) => m(x.cliente_id, x.cliente_nombre, 1, x.total)))
export const porDia = (v: Venta[]) => agrupar((m) => v.forEach((x) => m(dia(x.fecha), dia(x.fecha), 1, x.total))).sort((a, b) => a.id.localeCompare(b.id))
export const suma = <T,>(l: T[], f: (x: T) => number) => r2(l.reduce((s, x) => s + f(x), 0))

/** La caja se cuadra con quien recibió el dinero, no con el vendedor al que se le acredita la venta. */
export function cierre(ventas: Venta[], pagos: Pago[], usuarios: Perfil[], ven: string) {
  return usuarios.filter((u) => !ven || u.id === ven).map((u) => {
    const con = ventas.filter((v) => v.tipo === 'factura' && v.estado === 'emitida' && v.condicion === 'contado' && v.creado_por === u.id)
    const pag = pagos.filter((p) => !p.anulado && p.creado_por === u.id)
    const contado = suma(con.filter((v) => v.metodo === 'efectivo'), (v) => v.total), abonos = suma(pag.filter((p) => p.metodo === 'efectivo'), (p) => p.monto)
    const de = (m: string) => r2(suma(con.filter((v) => v.metodo === m), (v) => v.total) + suma(pag.filter((p) => p.metodo === m), (p) => p.monto))
    const transferencia = de('transferencia'), tarjeta = de('tarjeta')
    return { id: u.id, nombre: u.nombre, contado, abonos, transferencia, tarjeta, otros: r2(transferencia + tarjeta), efectivo: r2(contado + abonos) }
  }).filter((c) => c.efectivo || c.otros)
}

// ---------- Excel por módulo ----------
export type Modulo = 'ventas' | 'preventa' | 'cobros' | 'clientes' | 'inventario' | 'general'
export const TITULOS_PRODUCTO = ['Código', 'Nombre', 'Categoría', 'Unidad', 'Costo', 'Precio', 'Existencia', 'Existencia mínima', 'Cobra impuesto']
export const TITULOS_CLIENTE = ['Nombre', 'Identificación', 'Teléfono', 'Dirección', 'Ruta', 'Límite de crédito', 'Días de crédito']
const f = (s: string): Celda => { const [y, m, d] = (s.length === 10 ? s : dia(s)).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
const h = (s: string) => new Date(s).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false })
const ESTADO = { pendiente: 'Por aprobar', aprobado: 'Aprobado', facturado: 'Facturado', emitida: 'Vigente', anulado: 'Anulado' }
const cond = (v: Venta) => (v.condicion === 'credito' ? 'Crédito' : 'Contado')

export async function exportarModulo(modulo: Modulo, de: string, a: string, ven: string) {
  const admin = veTodo(), costos = puede('costos')
  const [vs, pgs, us, cls, prods, rutas, costosL, locales] = await Promise.all([
    ventasDe(de, a), pagosDe(de, a), db.perfiles.toArray(), db.clientes.toArray(), db.productos.toArray(), db.rutas.toArray(), db.costos.toArray(), db.ventas.toArray()])
  const costo = new Map(costosL.map((c) => [c.producto_id, c.costo])), prod = new Map(prods.map((p) => [p.id, p])), cli = new Map(cls.map((c) => [c.id, c]))
  const nombre = (id: string) => us.find((u) => u.id === id)?.nombre ?? '', ruta = (id?: string | null) => rutas.find((r) => r.id === id)?.nombre ?? ''
  const mias = vs.filter((v) => (admin ? !ven || v.vendedor_id === ven : v.vendedor_id === yo.id || v.creado_por === yo.id)).sort((x, y) => x.fecha.localeCompare(y.fecha))
  const facturas = mias.filter((v) => v.tipo === 'factura' && v.estado === 'emitida'), anuladas = mias.filter((v) => v.tipo === 'factura' && v.estado === 'anulado'), pedidos = mias.filter((v) => v.tipo === 'pedido')
  const quien = admin ? ven : yo.id
  const pagos = pgs.filter((p) => !quien || p.creado_por === quien).sort((x, y) => x.fecha.localeCompare(y.fecha)), vigentes = pagos.filter((p) => !p.anulado)
  // Un abono puede ser de una factura anterior al periodo: se completa con lo que hay en el equipo o en el servidor.
  const doc = new Map([...locales, ...vs].map((v) => [v.id, v]))
  const faltan = [...new Set(pagos.map((p) => p.venta_id).filter((id) => !doc.has(id)))]
  for (let i = 0; i < faltan.length; i += 100) (await enLinea(() => todo<Venta>(() => supabase.from('ventas').select(COLS_VENTA).in('id', faltan.slice(i, i + 100)).order('id')))).forEach((v) => doc.set(v.id, v))

  const abiertas = locales.filter((v) => v.tipo === 'factura' && v.estado === 'emitida' && v.saldo !== 0).sort((x, y) => (x.vence ?? '').localeCompare(y.vence ?? ''))
  const saldo = new Map<string, number>(); abiertas.forEach((v) => saldo.set(v.cliente_id, r2((saldo.get(v.cliente_id) ?? 0) + v.saldo)))
  const per = `${fecha(de)}${de === a ? '' : ` al ${fecha(a)}`}`
  const filasVenta = (l: Venta[]): Celda[][] => l.map((v) => [v.numero, f(v.fecha), h(v.fecha), v.cliente_nombre, ruta(cli.get(v.cliente_id)?.ruta_id), nombre(v.vendedor_id), cond(v), v.condicion === 'credito' ? '' : METODOS[v.metodo], v.vence ? f(v.vence) : '', ESTADO[v.estado], v.subtotal, v.descuento, v.impuesto, v.total, v.saldo, v.motivo_anulacion || v.alerta || v.notas])
  const T_VENTA = ['Número', 'Fecha', 'Hora', 'Cliente', 'Ruta', 'Vendedor', 'Condición', 'Pago', 'Vence', 'Estado', 'Subtotal', 'Descuento', 'Impuesto', 'Total', 'Saldo', 'Observación']
  const detalle = (hoja: string, l: Venta[]): Hoja => ({ hoja, titulos: ['Número', 'Fecha', 'Cliente', 'Vendedor', 'Código', 'Producto', 'Categoría', 'Unidad', 'Cantidad', 'Precio', 'Importe'], suma: [8, 10],
    filas: l.flatMap((v) => v.items.map((i) => [v.numero, f(v.fecha), v.cliente_nombre, nombre(v.vendedor_id), prod.get(i.producto_id)?.codigo ?? '', i.descripcion, prod.get(i.producto_id)?.categoria ?? '', i.unidad, i.cantidad, i.precio, i.total])) })
  const productos = porProducto(facturas), totalV = suma(facturas, (v) => v.total)
  const hProductos: Hoja = { hoja: 'Por producto', titulos: ['Código', 'Producto', 'Categoría', 'Cantidad', 'Venta sin impuesto', ...(costos ? ['Costo actual', 'Costo total', 'Ganancia estimada', 'Margen %'] : [])], suma: costos ? [3, 4, 6, 7] : [3, 4],
    filas: productos.map((g) => { const p = prod.get(g.id), c = costo.get(g.id) ?? 0, ct = r2(c * g.n); return [p?.codigo ?? '', g.nombre, p?.categoria ?? '', g.n, g.total, ...(costos ? [c, ct, r2(g.total - ct), g.total ? r2(((g.total - ct) / g.total) * 100) : 0] : [])] }) }
  const vendedores = us.map((u) => ({ u, l: facturas.filter((v) => v.vendedor_id === u.id) })).filter((x) => x.l.length)
  const contado = (l: Venta[]) => suma(l.filter((v) => v.condicion === 'contado'), (v) => v.total), credito = (l: Venta[]) => suma(l.filter((v) => v.condicion === 'credito'), (v) => v.total)
  const hVendedor: Hoja = { hoja: 'Por vendedor', titulos: ['Vendedor', 'Facturas', 'Contado', 'Crédito', 'Total'], suma: [1, 2, 3, 4], filas: vendedores.map(({ u, l }) => [u.nombre, l.length, contado(l), credito(l), suma(l, (v) => v.total)]) }
  const hCliente: Hoja = { hoja: 'Por cliente', titulos: ['Cliente', 'Ruta', 'Facturas', 'Total comprado', 'Debe hoy'], suma: [2, 3, 4], filas: porCliente(facturas).map((g) => [g.nombre, ruta(cli.get(g.id)?.ruta_id), g.n, g.total, saldo.get(g.id) ?? 0]) }
  const hDia: Hoja = { hoja: 'Por día', titulos: ['Fecha', 'Facturas', 'Contado', 'Crédito', 'Total'], suma: [1, 2, 3, 4], filas: porDia(facturas).map((g) => { const l = facturas.filter((v) => dia(v.fecha) === g.id); return [f(g.id), g.n, contado(l), credito(l), g.total] }) }
  const hRecibos: Hoja = { hoja: 'Recibos', titulos: ['Recibo', 'Fecha', 'Hora', 'Cliente', 'Factura', 'Recibió', 'Pago', 'Monto', 'Nota'], suma: [7], filas: vigentes.map((p) => [p.numero, f(p.fecha), h(p.fecha), doc.get(p.venta_id)?.cliente_nombre ?? cli.get(p.cliente_id)?.nombre ?? '', doc.get(p.venta_id)?.numero ?? '', nombre(p.creado_por), METODOS[p.metodo], p.monto, p.nota]) }
  const hoy = dia(), atraso = (v: Venta) => (v.vence && v.vence < hoy ? Math.round((Date.parse(hoy) - Date.parse(v.vence)) / 864e5) : 0)
  const tramo = (n: number) => (n === 0 ? 'Al día' : n <= 30 ? '1 a 30 días' : n <= 60 ? '31 a 60 días' : n <= 90 ? '61 a 90 días' : 'Más de 90 días')
  const hCobrar: Hoja = { hoja: 'Por cobrar hoy', titulos: ['Cliente', 'Teléfono', 'Ruta', 'Factura', 'Fecha', 'Vence', 'Días de atraso', 'Antigüedad', 'Vendedor', 'Total', 'Abonado', 'Saldo'], suma: [9, 10, 11],
    filas: abiertas.map((v) => [v.cliente_nombre, cli.get(v.cliente_id)?.telefono ?? '', ruta(cli.get(v.cliente_id)?.ruta_id), v.numero, f(v.fecha), v.vence ? f(v.vence) : '', atraso(v), v.saldo < 0 ? 'Saldo a favor' : tramo(atraso(v)), nombre(v.vendedor_id), v.total, r2(v.total - v.saldo), v.saldo]) }
  const caja = cierre(vs, pgs, us, quien)
  const hCaja: Hoja = { hoja: 'Cierre de caja', titulos: ['Usuario', 'Contado en efectivo', 'Abonos en efectivo', 'Efectivo a entregar', 'Transferencia', 'Tarjeta'], suma: [1, 2, 3, 4, 5], filas: caja.map((c) => [c.nombre, c.contado, c.abonos, c.efectivo, c.transferencia, c.tarjeta]) }
  const activos = prods.filter((p) => p.activo || p.stock !== 0).sort((x, y) => x.nombre.localeCompare(y.nombre))
  // Los primeros títulos son los mismos de la plantilla: este archivo se puede editar y volver a importar.
  const hExist: Hoja = { hoja: 'Productos', titulos: [...(costos ? TITULOS_PRODUCTO : TITULOS_PRODUCTO.filter((t) => t !== 'Costo')), ...(costos ? ['Valor al costo', 'Valor a la venta'] : []), 'Situación'], suma: costos ? [9, 10] : [],
    filas: activos.map((p) => { const c = costo.get(p.id) ?? 0, s = Math.max(0, p.stock); return [p.codigo, p.nombre, p.categoria, p.unidad, ...(costos ? [c] : []), p.precio, p.stock, p.stock_min, p.grava ? 'Sí' : 'No', ...(costos ? [r2(c * s), r2(p.precio * s)] : []), !p.activo ? 'Inactivo' : p.stock <= 0 ? 'Agotado' : p.stock <= p.stock_min ? 'Bajo' : 'Bien'] }) }
  const hClientes: Hoja = { hoja: 'Clientes', titulos: [...TITULOS_CLIENTE, 'Debe hoy', 'Crédito disponible', 'Estado'], suma: [7], filas: cls.filter((c) => puede('limites') || c.activo).sort((x, y) => x.nombre.localeCompare(y.nombre)).map((c) => { const s = saldo.get(c.id) ?? 0; return [c.nombre, c.identificacion, c.telefono, c.direccion, ruta(c.ruta_id), c.limite_credito, c.dias_credito, s, Math.max(0, r2(c.limite_credito - s)), c.activo ? 'Activo' : 'Inactivo'] }) }
  const resumen = (extra: Celda[][]): Hoja => ({ hoja: 'Resumen', titulos: ['Concepto', 'Valor'], filas: [['Periodo', per], ['Generado', `${fecha(hoy)} ${h(new Date().toISOString())}`], ['Usuario', quien ? nombre(quien) : 'Todos'], ...extra] })
  const rVentas: Celda[][] = [['Facturas vigentes', cant(facturas.length)], ['Venta total', totalV], ['Contado', contado(facturas)], ['Crédito', credito(facturas)], ['Descuentos', suma(facturas, (v) => v.descuento)], ['Impuesto', suma(facturas, (v) => v.impuesto)], ['Promedio por factura', facturas.length ? r2(totalV / facturas.length) : 0], ['Facturas anuladas', cant(anuladas.length)],
    ...(costos ? [['Ganancia estimada (con el costo actual)', r2(suma(productos, (g) => g.total) - suma(productos, (g) => (costo.get(g.id) ?? 0) * g.n))]] : [])]
  const rCobros: Celda[][] = [['Cobrado en abonos', suma(vigentes, (p) => p.monto)], ['Por cobrar hoy', suma(abiertas, (v) => v.saldo)], ['Vencido hoy', suma(abiertas.filter((v) => atraso(v) > 0), (v) => v.saldo)]]
  const hFact: Hoja = { hoja: 'Facturas', titulos: T_VENTA, suma: [10, 11, 12, 13, 14], filas: filasVenta(facturas) }, hAnul: Hoja = { hoja: 'Anuladas', titulos: T_VENTA, filas: filasVenta(anuladas) }

  let hojas: Hoja[]
  if (modulo === 'ventas') hojas = [resumen(rVentas), hFact, detalle('Detalle', facturas), hDia, hVendedor, hProductos, hCliente, hAnul]
  else if (modulo === 'preventa') {
    const n = (e: Venta['estado']) => pedidos.filter((p) => p.estado === e), viv = pedidos.filter((p) => p.estado !== 'anulado')
    hojas = [resumen([...(['pendiente', 'aprobado', 'facturado', 'anulado'] as const).flatMap((e): Celda[][] => [[`Pedidos: ${ESTADO[e]}`, cant(n(e).length)], [`Monto: ${ESTADO[e]}`, suma(n(e), (v) => v.total)]])]), { hoja: 'Pedidos', titulos: T_VENTA.filter((t) => t !== 'Saldo'), suma: [10, 11, 12, 13], filas: filasVenta(viv).map((x) => x.filter((_, i) => i !== 14)) }, detalle('Detalle', viv),
      { hoja: 'Productos pedidos', titulos: ['Código', 'Producto', 'Cantidad', 'Importe'], suma: [2, 3], filas: porProducto(viv).map((g) => [prod.get(g.id)?.codigo ?? '', g.nombre, g.n, g.total]) }]
  } else if (modulo === 'cobros') {
    const an = pagos.filter((p) => p.anulado)
    hojas = [resumen(rCobros), hCobrar, { hoja: 'Saldo por cliente', titulos: ['Cliente', 'Teléfono', 'Debe', 'Vencido', 'Límite de crédito'], suma: [2, 3], filas: [...saldo].sort((x, y) => y[1] - x[1]).map(([id, s]) => [cli.get(id)?.nombre ?? '', cli.get(id)?.telefono ?? '', s, suma(abiertas.filter((v) => v.cliente_id === id && atraso(v) > 0), (v) => v.saldo), cli.get(id)?.limite_credito ?? 0]) }, hRecibos, hCaja,
      ...(an.length ? [{ hoja: 'Recibos anulados', titulos: ['Recibo', 'Fecha', 'Factura', 'Recibió', 'Monto'], filas: an.map((p): Celda[] => [p.numero, f(p.fecha), doc.get(p.venta_id)?.numero ?? '', nombre(p.creado_por), p.monto]) }] : [])]
  } else if (modulo === 'clientes') {
    const compraron = new Set(facturas.map((v) => v.cliente_id))
    hojas = [hClientes, hCliente, { hoja: 'Sin compras', titulos: ['Cliente', 'Teléfono', 'Ruta', 'Dirección'], filas: cls.filter((c) => c.activo && !compraron.has(c.id)).map((c) => [c.nombre, c.telefono, ruta(c.ruta_id), c.direccion]) }, hCobrar]
  } else if (modulo === 'inventario') {
    hojas = [hExist, { hoja: 'Por reponer', titulos: ['Código', 'Producto', 'Existencia', 'Mínimo', 'Faltan'], filas: activos.filter((p) => p.activo && p.stock <= p.stock_min).map((p) => [p.codigo, p.nombre, p.stock, p.stock_min, Math.round((p.stock_min - p.stock) * 1000) / 1000]) }, hProductos]
    if (puede('inventario')) {
      type M = { fecha: string; tipo: string; cantidad: number; existencia: number; nota: string; producto_id: string; usuario_id: string; ventas: { numero: string } | null }
      const [i, z] = limites(de, a)
      const m = await todo<M>(() => supabase.from('movimientos').select('id,fecha,tipo,cantidad,existencia,nota,producto_id,usuario_id,ventas(numero)').gte('fecha', i).lte('fecha', z).order('id')).catch(() => { throw new Error('Los movimientos de inventario necesitan internet') })
      hojas.splice(1, 0, { hoja: 'Movimientos', titulos: ['Fecha', 'Hora', 'Código', 'Producto', 'Movimiento', 'Cantidad', 'Existencia', 'Documento', 'Usuario', 'Motivo'], filas: m.map((x) => [f(x.fecha), h(x.fecha), prod.get(x.producto_id)?.codigo ?? '', prod.get(x.producto_id)?.nombre ?? '', MOVIMIENTO[x.tipo], x.cantidad, x.existencia, x.ventas?.numero ?? '', nombre(x.usuario_id), x.nota]) })
    }
  } else hojas = [resumen([...rVentas, ...rCobros]), hCaja, hDia, hVendedor, hProductos, hCliente, hFact, detalle('Detalle', facturas), hRecibos, hCobrar, hAnul]
  await exportar(`Alice_${modulo === 'general' ? 'reporte' : modulo}_${de}${de === a ? '' : `_a_${a}`}.xlsx`, hojas)
}
export const MOVIMIENTO: Record<string, string> = { entrada: 'Entrada', salida: 'Salida', conteo: 'Conteo físico', venta: 'Venta', anulacion: 'Anulación' }
