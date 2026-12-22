import type { Config } from './db'

export const CONFIG_BASE: Config = {
  id: 1, empresa: 'Distribución Alice', identificacion: '', direccion: '', telefono: '', moneda: 'C$',
  impuesto_nombre: 'IVA', impuesto_pct: 0, descuento_max: 0, papel: '80', pie: '¡Gracias por su compra!',
}
let moneda = 'C$'
export const usarMoneda = (m: string) => { moneda = m }

/** Redondeo a centavos igual al de la base de datos (evita errores como 1.005 → 1.00). */
export const r2 = (n: number) => (Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toFixed(4)))) / 100

export const num = (n: number, d = 2) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
export const cant = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
export const dinero = (n: number) => `${n < 0 ? '-' : ''}${moneda} ${num(Math.abs(n))}`
export const dineroCorto = (n: number) =>
  Math.abs(n) >= 1e6 ? `${cant(Math.round(n / 1e4) / 100)}M` : Math.abs(n) >= 1e4 ? `${cant(Math.round(n / 100) / 10)}K` : cant(Math.round(n))

/** Día en hora local, AAAA-MM-DD. */
export const dia = (f: Date | string = new Date()) => {
  const d = new Date(f)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const sumarDias = (n: number, desde = new Date()) => {
  const d = new Date(desde); d.setDate(d.getDate() + n); return dia(d)
}
/** Acepta un instante ISO o un día suelto, sin correrlo por zona horaria. */
export const fecha = (f: string) => {
  const [a, m, d] = (f.length === 10 ? f : dia(f)).split('-'); return `${d}/${m}/${a}`
}
export const hora = (f: string) => new Date(f).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: true })

export interface Linea { cantidad: number; precio: number; grava: boolean }
export function totales(items: Linea[], descPct: number, impPct: number) {
  const subtotal = r2(items.reduce((s, i) => s + r2(i.cantidad * i.precio), 0))
  const gravado = r2(items.reduce((s, i) => s + (i.grava ? r2(i.cantidad * i.precio) : 0), 0))
  const descuento = r2((subtotal * descPct) / 100)
  const impuesto = r2((gravado * (100 - descPct) * impPct) / 10000)
  return { subtotal, descuento, impuesto, total: r2(subtotal - descuento + impuesto) }
}
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const coincide = (q: string, ...campos: string[]) => {
  const t = norm(campos.join(' ')); return norm(q).split(/\s+/).every((p) => t.includes(p))
}
export const DIAS = [['1', 'Lun'], ['2', 'Mar'], ['3', 'Mié'], ['4', 'Jue'], ['5', 'Vie'], ['6', 'Sáb'], ['0', 'Dom']] as const
export const METODOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' } as const
