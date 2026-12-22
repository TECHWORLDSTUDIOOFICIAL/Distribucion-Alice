import Dexie, { type Table } from 'dexie'

export type Rol = 'admin' | 'vendedor'
export type Metodo = 'efectivo' | 'transferencia' | 'tarjeta'
export type Condicion = 'contado' | 'credito'
export const PERMISOS = [
  ['facturar', 'Emitir facturas', 'Vender'], ['preventa', 'Tomar pedidos de preventa', 'Vender'], ['credito', 'Vender a crédito', 'Vender'], ['cobrar', 'Cobrar abonos', 'Vender'],
  ['clientes', 'Editar clientes', 'Clientes'], ['limites', 'Asignar crédito, rutas e importar clientes', 'Clientes'],
  ['inventario', 'Cambiar productos, precios y existencias', 'Inventario'], ['costos', 'Ver costos y ganancias', 'Inventario'],
  ['ver_todo', 'Ver ventas y reportes de todos', 'Control'], ['aprobar', 'Aprobar pedidos y ver la carga', 'Control'], ['anular', 'Anular facturas y recibos', 'Control'], ['exportar', 'Exportar a Excel', 'Control'],
] as const
export type Permiso = (typeof PERMISOS)[number][0]
export const BASICOS: Permiso[] = ['facturar', 'preventa', 'credito', 'cobrar', 'clientes', 'exportar']
export interface Perfil { id: string; nombre: string; email: string; rol: Rol; activo: boolean; permisos?: Permiso[]; con_pin?: boolean }
export interface Config {
  id: number; empresa: string; identificacion: string; direccion: string; telefono: string; correo?: string; moneda: string
  impuesto_nombre: string; impuesto_pct: number; descuento_max: number; papel: '58' | '80' | 'carta'; pie: string
}
export interface Ruta { id: string; nombre: string; dias: string; activo: boolean }
export interface Cliente {
  id: string; nombre: string; identificacion: string; telefono: string; direccion: string; ruta_id: string | null
  limite_credito: number; dias_credito: number; activo: boolean
}
export interface Producto {
  id: string; codigo: string; nombre: string; categoria: string; unidad: string; precio: number
  stock: number; stock_min: number; grava: boolean; activo: boolean
}
export interface Item {
  linea: number; producto_id: string; descripcion: string; unidad: string; cantidad: number; precio: number; grava: boolean; total: number
}
/** Presente solo mientras el documento no ha llegado al servidor. */
export type Envio = 'pendiente' | 'error'
export interface Venta {
  id: string; tipo: 'pedido' | 'factura'; numero: string; dispositivo_id: string; consecutivo: number
  vendedor_id: string; creado_por: string; cliente_id: string; cliente_nombre: string
  condicion: Condicion; metodo: Metodo; subtotal: number; descuento_pct: number; descuento: number
  impuesto_pct: number; impuesto: number; total: number; saldo: number
  estado: 'pendiente' | 'aprobado' | 'facturado' | 'emitida' | 'anulado'
  fecha: string; vence: string | null; pedido_id: string | null; notas: string; alerta: string; motivo_anulacion: string
  items: Item[]; envio?: Envio
}
export interface Pago {
  id: string; numero: string; dispositivo_id: string; consecutivo: number; venta_id: string; cliente_id: string
  creado_por: string; monto: number; metodo: Metodo; nota: string; anulado: boolean; fecha: string; envio?: Envio
}
export interface EnCola {
  n?: number; tipo: 'cliente' | 'venta' | 'pago'; ref: string; titulo: string; datos: Record<string, unknown>; error?: string
}

export class BaseLocal extends Dexie {
  productos!: Table<Producto, string>
  costos!: Table<{ producto_id: string; costo: number }, string>
  clientes!: Table<Cliente, string>
  rutas!: Table<Ruta, string>
  perfiles!: Table<Perfil, string>
  ventas!: Table<Venta, string>
  pagos!: Table<Pago, string>
  kv!: Table<{ k: string; v: unknown }, string>
  cola!: Table<EnCola, number>
  constructor(uid: string) {
    // Una base por usuario: lo pendiente de uno nunca se envía con la sesión de otro.
    super(`alice-${uid}`)
    this.version(1).stores({
      productos: 'id', costos: 'producto_id', clientes: 'id', rutas: 'id', perfiles: 'id',
      ventas: 'id, fecha, cliente_id', pagos: 'id, venta_id, fecha', kv: 'k', cola: '++n, ref',
    })
  }
}

export let db: BaseLocal
export let yo: Perfil

/** Lo que puede hacer quien está usando la app. El servidor aplica las mismas reglas. */
export const puede = (p: Permiso, u: Perfil = yo) => u.rol === 'admin' || (u.permisos ?? BASICOS).includes(p)
export const veTodo = (u: Perfil = yo) => puede('ver_todo', u) || puede('aprobar', u) || puede('anular', u)

/** Usuario que entró con su código en esta ventana. Vacío: panel de usuarios, o un equipo que aún usa el acceso anterior. */
export const activo = sessionStorage.getItem('alice.activo')
export const claveSesion = (id: string) => `alice.ses.${id}`
const CLAVE = activo ? `alice.perfil.${activo}` : 'alice.perfil'
export const guardarPerfil = (p: Perfil) => localStorage.setItem(`alice.perfil.${p.id}`, JSON.stringify(p))
export function perfilGuardado(): Perfil | null {
  try { return JSON.parse(localStorage.getItem(CLAVE) ?? 'null') } catch { return null }
}
export function abrir(p: Perfil) {
  if (yo?.id !== p.id || !db) { db?.close(); db = new BaseLocal(p.id) }
  yo = p
  localStorage.setItem(CLAVE, JSON.stringify(p))
}

export async function kv<T>(k: string): Promise<T | undefined> { return (await db.kv.get(k))?.v as T | undefined }
