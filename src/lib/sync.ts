import { useSyncExternalStore } from 'react'
import { db, yo, kv, abrir, puede, veTodo, type Venta, type Pago, type Cliente, type Item, type Metodo, type Condicion, type Perfil, type EnCola } from './db'
import { supabase, SUPABASE_CLAVE, SUPABASE_URL } from './supabase'
import { equipo, guardarPanel, type Persona } from './acceso'
import { r2, sumarDias, totales } from './formato'
import { Equipo, esNativo } from './nativo'

// ---------- Estado visible en la barra superior ----------
interface Estado { conexion: boolean; trabajando: boolean; ultimo: number | null; aviso: '' | 'sesion' | 'bloqueado' | 'error'; detalle: string }
let estado: Estado = { conexion: navigator.onLine, trabajando: false, ultimo: null, aviso: '', detalle: '' }
const oyentes = new Set<() => void>()
const poner = (p: Partial<Estado>) => { estado = { ...estado, ...p }; oyentes.forEach((f) => f()) }
export const useSync = () => useSyncExternalStore((f) => { oyentes.add(f); return () => oyentes.delete(f) }, () => estado)

class SinRed extends Error {}
class SinSesion extends Error {}

// ---------- Crear documentos (siempre local primero) ----------
async function siguiente(clase: 'factura' | 'pedido' | 'recibo') {
  const dispositivo = await kv<string>('dispositivo'); const serie = await kv<number>('serie')
  if (!dispositivo || !serie) throw new Error('Este equipo aún no está registrado. Conéctese a internet una vez para activarlo')
  const n = ((await kv<number>(`n_${clase}`)) ?? 0) + 1
  await db.kv.put({ k: `n_${clase}`, v: n })
  const letra = { factura: 'F', pedido: 'P', recibo: 'R' }[clase]
  return { dispositivo_id: dispositivo, consecutivo: n, numero: `${letra}${String(serie).padStart(2, '0')}-${String(n).padStart(6, '0')}` }
}

export interface NuevaVenta {
  tipo: 'pedido' | 'factura'; cliente: Cliente; condicion: Condicion; metodo: Metodo; descuento_pct: number
  impuesto_pct: number; notas: string; pedido_id: string | null; items: Omit<Item, 'linea' | 'total'>[]
}
export async function crearVenta(d: NuevaVenta): Promise<Venta> {
  const v = await db.transaction('rw', db.kv, db.ventas, db.productos, db.cola, async () => {
    const pedido = d.pedido_id ? await db.ventas.get(d.pedido_id) : undefined
    if (pedido && pedido.estado !== 'aprobado') throw new Error('Este pedido ya fue facturado o anulado')
    const doc = await siguiente(d.tipo)
    const credito = d.condicion === 'credito'
    const t = totales(d.items, d.descuento_pct, d.impuesto_pct)
    const venta: Venta = {
      id: crypto.randomUUID(), tipo: d.tipo, ...doc, vendedor_id: pedido?.vendedor_id ?? yo.id, creado_por: yo.id,
      cliente_id: d.cliente.id, cliente_nombre: d.cliente.nombre, condicion: d.condicion, metodo: d.metodo,
      descuento_pct: d.descuento_pct, impuesto_pct: d.impuesto_pct, ...t,
      saldo: d.tipo === 'factura' && credito ? t.total : 0, estado: d.tipo === 'factura' ? 'emitida' : 'pendiente',
      fecha: new Date().toISOString(), vence: credito ? sumarDias(d.cliente.dias_credito) : null,
      pedido_id: d.pedido_id, notas: d.notas, alerta: '', motivo_anulacion: '',
      items: d.items.map((i, n) => ({ ...i, linea: n + 1, total: r2(i.cantidad * i.precio) })), envio: 'pendiente',
    }
    await db.ventas.add(venta)
    if (venta.tipo === 'factura') await descontar(venta)
    if (pedido) await db.ventas.update(pedido.id, { estado: 'facturado' })
    const { envio: _e, ...datos } = venta
    await db.cola.add({ tipo: 'venta', ref: venta.id, titulo: `${venta.tipo === 'factura' ? 'Factura' : 'Pedido'} ${venta.numero} · ${venta.cliente_nombre}`, datos })
    return venta
  })
  void sincronizar()
  return v
}

export async function crearPago(venta: Venta, monto: number, metodo: Metodo, nota: string): Promise<Pago> {
  const p = await db.transaction('rw', db.kv, db.ventas, db.pagos, db.cola, async () => {
    const v = await db.ventas.get(venta.id)
    if (!v || v.estado !== 'emitida' || monto <= 0 || monto > v.saldo) throw new Error('El abono debe ser mayor que cero y no pasar del saldo')
    const doc = await siguiente('recibo')
    const datos = {
      id: crypto.randomUUID(), ...doc, venta_id: v.id, cliente_id: v.cliente_id, creado_por: yo.id,
      monto: r2(monto), metodo, nota, anulado: false, fecha: new Date().toISOString(),
    }
    await db.pagos.add({ ...datos, envio: 'pendiente' })
    await db.ventas.update(v.id, { saldo: r2(v.saldo - monto) })
    await db.cola.add({ tipo: 'pago', ref: datos.id, titulo: `Recibo ${datos.numero} · ${v.cliente_nombre}`, datos })
    return datos as Pago
  })
  void sincronizar()
  return p
}

export async function guardarCliente(c: Cliente) {
  await db.transaction('rw', db.clientes, db.cola, async () => {
    await db.clientes.put(c)
    await db.cola.add({ tipo: 'cliente', ref: c.id, titulo: `Cliente ${c.nombre}`, datos: { ...c } })
  })
  void sincronizar()
}

// ---------- Respaldo de lo pendiente ----------
export async function respaldo() {
  const cola = await db.cola.toArray()
  return new Blob([JSON.stringify({ sistema: 'alice', usuario: yo.id, nombre: yo.nombre, fecha: new Date().toISOString(), cola })], { type: 'application/json' })
}
/** Vuelve a poner en cola un respaldo. Lo que ya llegó al servidor se ignora allá, así que no duplica. */
export async function restaurar(f: File) {
  let r: { sistema?: string; usuario?: string; nombre?: string; cola?: EnCola[] }
  try { r = JSON.parse(await f.text()) } catch { throw new Error('El archivo no es un respaldo válido') }
  if (r.sistema !== 'alice' || !Array.isArray(r.cola)) throw new Error('El archivo no es un respaldo válido')
  if (r.usuario !== yo.id) throw new Error(`Este respaldo es de ${r.nombre ?? 'otro usuario'}. Entre con ese usuario para recuperarlo`)
  const validos = r.cola.filter((e) => e.tipo in FUNCION && e.ref && e.datos)
  const n = await db.transaction('rw', db.cola, db.ventas, db.pagos, db.clientes, async () => {
    const hay = new Set((await db.cola.toArray()).map((e) => e.ref)); let n = 0
    for (const { tipo, ref, titulo, datos } of validos) {
      if (tipo !== 'cliente' && hay.has(ref)) continue
      if (tipo === 'venta') { if (await db.ventas.get(ref)) continue; await db.ventas.add({ ...(datos as unknown as Venta), envio: 'pendiente' }) }
      if (tipo === 'pago') { if (await db.pagos.get(ref)) continue; await db.pagos.add({ ...(datos as unknown as Pago), envio: 'pendiente' }) }
      if (tipo === 'cliente') { if (await db.clientes.get(ref)) continue; await db.clientes.add(datos as unknown as Cliente) }
      await db.cola.add({ tipo, ref, titulo, datos }); n++
    }
    return n
  })
  await sincronizar()
  return n
}

async function descontar(v: Venta) {
  for (const i of v.items) {
    const p = await db.productos.get(i.producto_id)
    if (p) await db.productos.update(p.id, { stock: p.stock - i.cantidad })
  }
}

// ---------- Subir ----------
const FUNCION = { cliente: 'guardar_cliente', venta: 'registrar_venta', pago: 'registrar_pago' } as const

async function subir() {
  // Se relee la cola en cada vuelta: puede entrar una venta nueva mientras se envía otra.
  let desde = 0
  for (;;) {
    const e = await db.cola.where('n').above(desde).first()
    if (!e) return
    desde = e.n!
    const { error, status } = await supabase.rpc(FUNCION[e.tipo], { p: e.datos })
    if (error) {
      if (status === 0 || status >= 500 || status === 429 || status === 408) throw new SinRed()
      if (status === 401) throw new SinSesion()
      await marcar(e, 'error', error.message)
    } else await marcar(e)
  }
}
async function marcar(e: EnCola, envio?: 'error', mensaje?: string) {
  await db.transaction('rw', db.cola, db.ventas, db.pagos, async () => {
    if (envio) await db.cola.update(e.n!, { error: mensaje })
    else await db.cola.delete(e.n!)
    if (e.tipo === 'venta') await db.ventas.update(e.ref, { envio })
    if (e.tipo === 'pago') await db.pagos.update(e.ref, { envio })
  })
}

// ---------- Bajar ----------
type Consulta = { range(a: number, b: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null; status: number }> }
export const diasLocales = (p: Perfil = yo) => (veTodo(p) ? 366 : 60)
export async function todo<T>(q: () => Consulta): Promise<T[]> {
  const filas: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error, status } = await q().range(i, i + 999)
    if (error) {
      if (status === 401) throw new SinSesion()
      if (status === 0 || status >= 500) throw new SinRed()
      throw new Error(error.message)
    }
    filas.push(...(data as T[]))
    if (data!.length < 1000) return filas
  }
}
export const COLS_PAGO = 'id,numero,dispositivo_id,consecutivo,venta_id,cliente_id,creado_por,monto,metodo,nota,anulado,fecha,actualizado_en'
export const COLS_VENTA = 'id,tipo,numero,dispositivo_id,consecutivo,vendedor_id,creado_por,cliente_id,cliente_nombre,condicion,metodo,subtotal,descuento_pct,descuento,impuesto_pct,impuesto,total,saldo,estado,fecha,vence,pedido_id,notas,alerta,motivo_anulacion,actualizado_en,items:venta_items(linea,producto_id,descripcion,unidad,cantidad,precio,grava,total)'

async function bajar() {
  const perfiles = await todo<Perfil>(() => supabase.from('perfiles').select('id,nombre,email,rol,activo,permisos,con_pin').order('id'))
  const mio = perfiles.find((p) => p.id === yo.id)
  if (!mio?.activo) { poner({ aviso: 'bloqueado' }); return false }
  const cambioRol = veTodo(mio) !== veTodo()
  abrir(mio)
  if (equipo()) guardarPanel(perfiles.filter((p) => p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre)) as Persona[])

  if (!(await kv('serie'))) {
    let id = await kv<string>('dispositivo')
    if (!id) { id = crypto.randomUUID(); await db.kv.put({ k: 'dispositivo', v: id }) }
    const { data, error, status } = await supabase.rpc('registrar_dispositivo', { p_id: id })
    if (error) throw status === 0 ? new SinRed() : new Error(error.message)
    await db.kv.put({ k: 'serie', v: data })
  }

  if (cambioRol) await db.kv.bulkDelete(['marca_ventas', 'marca_pagos'])
  const inicio = new Date(Date.now() - diasLocales(mio) * 864e5).toISOString()
  const mv = await kv<string>('marca_ventas'), mp = await kv<string>('marca_pagos')
  const [config, rutas, clientes, productos, costos, ventas, pagos] = await Promise.all([
    todo(() => supabase.from('configuracion').select('*').order('id')),
    todo<never>(() => supabase.from('rutas').select('*').order('id')),
    todo<Cliente>(() => supabase.from('clientes').select('id,nombre,identificacion,telefono,direccion,ruta_id,limite_credito,dias_credito,activo').order('id')),
    todo<never>(() => supabase.from('productos').select('*').order('id')),
    puede('costos') ? todo<never>(() => supabase.from('producto_costos').select('*').order('producto_id')) : [],
    todo<Venta & { actualizado_en: string }>(() => {
      const q = supabase.from('ventas').select(COLS_VENTA)
      return (mv ? q.gte('actualizado_en', mv) : q.or(`fecha.gte.${inicio},saldo.neq.0,estado.in.(pendiente,aprobado)`)).order('id')
    }),
    todo<Pago & { actualizado_en: string }>(() => {
      const q = supabase.from('pagos').select(COLS_PAGO)
      return (mp ? q.gte('actualizado_en', mp) : q.gte('fecha', inicio)).order('id')
    }),
  ])

  await db.transaction('rw', [db.kv, db.rutas, db.clientes, db.productos, db.costos, db.ventas, db.pagos, db.perfiles, db.cola], async () => {
    const cola = await db.cola.toArray()
    const enCola = new Set(cola.map((e) => e.ref))
    await db.kv.put({ k: 'config', v: config[0] })
    await db.perfiles.bulkPut(perfiles)
    await db.rutas.bulkPut(rutas)
    await db.clientes.bulkPut(clientes.filter((c) => !enCola.has(c.id)))
    await db.productos.bulkPut(productos)
    await db.costos.clear(); await db.costos.bulkPut(costos)
    const nuevas = ventas.filter((v) => !enCola.has(v.id))
    nuevas.forEach((v) => v.items.sort((a, b) => a.linea - b.linea))
    await db.ventas.bulkPut(nuevas)
    await db.pagos.bulkPut(pagos.filter((p) => !enCola.has(p.id)))
    // Lo que sigue sin enviarse se vuelve a aplicar encima de los datos frescos del servidor.
    const frescas = new Set(nuevas.map((v) => v.id))
    for (const e of cola) {
      if (e.tipo === 'venta') {
        const v = e.datos as unknown as Venta
        if (v.tipo === 'factura') await descontar(v)
        if (v.pedido_id && frescas.has(v.pedido_id)) await db.ventas.update(v.pedido_id, { estado: 'facturado' })
      } else if (e.tipo === 'pago') {
        const p = e.datos as unknown as Pago
        const v = frescas.has(p.venta_id) ? await db.ventas.get(p.venta_id) : undefined
        if (v) await db.ventas.update(v.id, { saldo: r2(v.saldo - p.monto) })
      }
    }
    // Se retrocede 5 minutos para no perder transacciones que terminaron fuera de orden.
    const marca = (f: { actualizado_en: string }[]) => new Date(f.reduce((m, x) => Math.max(m, Date.parse(x.actualizado_en)), 0) - 3e5).toISOString()
    if (ventas.length) await db.kv.put({ k: 'marca_ventas', v: marca(ventas) })
    if (pagos.length) await db.kv.put({ k: 'marca_pagos', v: marca(pagos) })
  })
  return true
}

// ---------- Copia para el envío en segundo plano (solo Android) ----------
let sesion: { access_token: string; expires_at?: number; user: { id: string } } | null = null
supabase.auth.onAuthStateChange((_, s) => { sesion = s })
async function copiarPendientes() {
  if (!esNativo || !db) return
  const cola = await db.cola.toArray()
  const s = sesion?.user.id === yo.id ? sesion : null
  await Equipo.pendientes({ usuario: yo.id, datos: cola.length ? JSON.stringify({ url: SUPABASE_URL, clave: SUPABASE_CLAVE, token: s?.access_token ?? '', vence: s?.expires_at ?? 0, cola: cola.map((e) => ({ funcion: FUNCION[e.tipo], datos: e.datos })) }) : '' })
}

// ---------- Ciclo ----------
let enCurso: Promise<void> | null = null
let repetir = false
export function sincronizar(): Promise<void> {
  if (enCurso) { repetir = true; return enCurso }
  enCurso = (async () => {
    do { repetir = false; await ciclo() } while (repetir)
  })().finally(() => { enCurso = null })
  return enCurso
}
async function ciclo() {
  if (!db) return
  await copiarPendientes().catch(console.error)
  if (!navigator.onLine) { poner({ conexion: false }); return }
  poner({ trabajando: true })
  try {
    const { data: { session }, error } = await supabase.auth.getSession()
    if (error?.name === 'AuthRetryableFetchError') throw new SinRed()
    if (session?.user.id !== yo.id) throw new SinSesion()
    // Un solo envío a la vez aunque haya varias pestañas abiertas.
    const correr = async () => { await subir(); return bajar() }
    const bien = navigator.locks ? await navigator.locks.request(`alice-${yo.id}`, correr) : await correr()
    poner({ conexion: true, ...(bien ? { ultimo: Date.now(), aviso: '', detalle: '' } : {}) })
  } catch (e) {
    if (e instanceof SinRed) poner({ conexion: false })
    else if (e instanceof SinSesion) poner({ conexion: true, aviso: 'sesion' })
    else { console.error(e); poner({ aviso: 'error', detalle: (e as Error).message }) }
  } finally { poner({ trabajando: false }); await copiarPendientes().catch(console.error) }
}

export function iniciarSync() {
  poner({ aviso: '', detalle: '', ultimo: null })
  void navigator.storage?.persist?.()
  const ya = () => void sincronizar()
  const visible = () => { if (document.visibilityState === 'visible') ya() }
  const caida = () => poner({ conexion: false })
  addEventListener('online', ya); addEventListener('alice:volver', ya); addEventListener('offline', caida); document.addEventListener('visibilitychange', visible)
  const t = setInterval(visible, 120_000)
  ya()
  return () => { removeEventListener('online', ya); removeEventListener('alice:volver', ya); removeEventListener('offline', caida); document.removeEventListener('visibilitychange', visible); clearInterval(t) }
}
