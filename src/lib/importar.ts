import leer from 'read-excel-file/universal'
import { db, type Cliente, type Producto } from './db'
import { rpc } from './supabase'
import { sincronizar } from './sync'
import { exportar } from './excel'
import { TITULOS_CLIENTE, TITULOS_PRODUCTO } from './informes'

export type Clase = 'productos' | 'clientes'
export interface Fila { n: number; clave: string; nombre: string; nuevo: boolean; errores: string[]; datos: Record<string, unknown> }
export interface Revision { filas: Fila[]; rutas: { id: string; nombre: string }[]; ignoradas: string[] }

const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim()
const ALIAS: Record<Clase, Record<string, string[]>> = {
  productos: {
    codigo: ['codigo', 'cod', 'sku', 'codigo de barra', 'codigo de barras', 'referencia'], nombre: ['nombre', 'producto', 'descripcion', 'articulo'], categoria: ['categoria', 'familia', 'linea', 'grupo'],
    unidad: ['unidad', 'unidad de medida', 'medida', 'um', 'presentacion'], costo: ['costo', 'precio costo', 'precio de costo', 'costo unitario', 'precio compra', 'precio de compra'], precio: ['precio', 'precio venta', 'precio de venta', 'pvp', 'precio unitario'],
    existencia: ['existencia', 'existencias', 'stock', 'cantidad', 'inventario', 'existencia inicial'], stock_min: ['existencia minima', 'stock minimo', 'minimo'], grava: ['cobra impuesto', 'impuesto', 'iva', 'gravado'],
  },
  clientes: {
    nombre: ['nombre', 'cliente', 'negocio', 'nombre o negocio', 'razon social'], identificacion: ['identificacion', 'cedula', 'ruc', 'rtn', 'nit', 'dni', 'registro fiscal'], telefono: ['telefono', 'celular', 'tel', 'whatsapp', 'movil'],
    direccion: ['direccion', 'ubicacion', 'domicilio'], ruta: ['ruta', 'zona', 'sector'], limite_credito: ['limite de credito', 'limite credito', 'limite', 'credito'], dias_credito: ['dias de credito', 'dias credito', 'plazo', 'dias'],
  },
}
/** Entiende 1250.5, "1,250.50", "1.250,50" y "C$ 125". Devuelve null si no es un número. */
export function numero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = String(v).replace(/[^\d.,-]/g, '')
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.')
  if (c >= 0 && p >= 0) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  else if (c >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : null
}

export async function revisar(clase: Clase, archivo: File): Promise<Revision> {
  if (!/\.xlsx$/i.test(archivo.name)) throw new Error('El archivo debe ser Excel .xlsx. Si es .xls o .csv, ábralo en Excel y use Guardar como → Libro de Excel')
  let hojas: { data: unknown[][] }[]
  try { hojas = (await leer(await archivo.arrayBuffer() as never)) as never } catch { throw new Error('No se pudo leer el archivo. Verifique que sea un Excel válido y sin contraseña') }
  const alias = ALIAS[clase]
  const campo = (t: unknown) => { const x = norm(t); return x ? Object.keys(alias).find((k) => alias[k].includes(x)) : undefined }
  let mejor: { filas: unknown[][]; en: number; cols: (string | undefined)[] } | null = null, max = 1
  for (const h of hojas) h.data.slice(0, 15).forEach((f, en) => { const cols = f.map(campo), n = new Set(cols.filter(Boolean)).size; if (n > max && cols.includes('nombre')) { max = n; mejor = { filas: h.data, en, cols } } })
  if (!mejor) throw new Error('No se encontraron los títulos de las columnas. Descargue la plantilla y copie ahí sus datos')
  const { filas, en, cols } = mejor as { filas: unknown[][]; en: number; cols: (string | undefined)[] }
  if (clase === 'productos' && !cols.includes('codigo')) throw new Error('Falta la columna Código')
  const crudas = filas.slice(en + 1).map((f, i) => {
    const o: Record<string, unknown> = {}
    cols.forEach((c, j) => { const v = f[j]; if (c && !(c in o) && v !== null && v !== undefined && String(v).trim() !== '') o[c] = typeof v === 'string' ? v.trim() : v })
    return { n: en + i + 2, o }
  }).filter(({ o }) => Object.keys(o).length && !(norm(o.codigo ?? o.nombre) === 'total' && !(clase === 'productos' && o.nombre)))
  if (!crudas.length) throw new Error('El archivo tiene títulos pero no tiene datos')
  if (crudas.length > 10000) throw new Error('El archivo tiene más de 10,000 filas. Divídalo en partes')
  const ignoradas = filas[en].filter((t, i) => t && !cols[i]).map(String)
  const vistos = new Map<string, number>()
  const num = (o: Record<string, unknown>, k: string, t: string, err: string[], entero = false) => {
    if (!(k in o)) return undefined
    const x = numero(o[k]); if (x === null || x < 0 || (entero && !Number.isInteger(x))) { err.push(`${t} no es válido: ${o[k]}`); return undefined }
    return x
  }

  if (clase === 'productos') {
    const actuales = new Map((await db.productos.toArray()).map((p) => [p.codigo.toLowerCase(), p])), costos = new Map((await db.costos.toArray()).map((c) => [c.producto_id, c.costo]))
    return { rutas: [], ignoradas, filas: crudas.map(({ n, o }) => {
      const err: string[] = [], codigo = String(o.codigo ?? '').trim(), p: Producto | undefined = actuales.get(codigo.toLowerCase())
      const precio = num(o, 'precio', 'Precio', err), costo = num(o, 'costo', 'Costo', err), min = num(o, 'stock_min', 'Existencia mínima', err)
      // Una existencia negativa puede venir de un Excel exportado: para un producto que ya existe solo se omite.
      const neg = p && 'existencia' in o && (numero(o.existencia) ?? 0) < 0
      const existencia = neg ? undefined : num(o, 'existencia', 'Existencia', err)
      if (!codigo) err.push('Falta el código'); if (!p && !o.nombre) err.push('Falta el nombre'); if (!p && precio === undefined && !('precio' in o)) err.push('Falta el precio')
      const rep = vistos.get(codigo.toLowerCase()); if (codigo && rep) err.push(`Código repetido en la fila ${rep}`); else vistos.set(codigo.toLowerCase(), n)
      const g = 'grava' in o ? !['no', 'n', '0', 'false', 'exento', '0%'].includes(norm(o.grava)) : p?.grava ?? true
      const nombre = String(o.nombre ?? p?.nombre ?? '')
      // Celda vacía = conservar lo que ya tenía el producto.
      return { n, clave: codigo, nombre, nuevo: !p, errores: err, datos: { id: p?.id ?? crypto.randomUUID(), codigo: p?.codigo ?? codigo, nombre, categoria: String(o.categoria ?? p?.categoria ?? ''), unidad: String(o.unidad ?? p?.unidad ?? 'Unidad'),
        costo: costo ?? (p ? costos.get(p.id) ?? 0 : 0), precio: precio ?? p?.precio, stock_min: min ?? p?.stock_min ?? 0, grava: g, activo: p?.activo ?? true, existencia, stock_inicial: p ? 0 : existencia ?? 0 } }
    }) }
  }
  const cls = await db.clientes.toArray(), porId = new Map(cls.filter((c) => c.identificacion).map((c) => [norm(c.identificacion), c])), porNombre = new Map(cls.map((c) => [norm(c.nombre), c]))
  const rutasMap = new Map((await db.rutas.toArray()).map((r) => [norm(r.nombre), r.id])), rutas: Revision['rutas'] = []
  return { rutas, ignoradas, filas: crudas.map(({ n, o }) => {
    const err: string[] = [], ident = String(o.identificacion ?? '').trim(), nom = String(o.nombre ?? '').trim()
    const c: Cliente | undefined = (ident && porId.get(norm(ident))) || porNombre.get(norm(nom)) || undefined
    if (!nom && !c) err.push('Falta el nombre')
    const lim = num(o, 'limite_credito', 'Límite de crédito', err), dias = num(o, 'dias_credito', 'Días de crédito', err, true)
    if ((dias ?? 0) > 365) err.push('Días de crédito no puede pasar de 365')
    const clave = c?.id ?? (ident ? `i${norm(ident)}` : norm(nom)), rep = vistos.get(clave); if (rep) err.push(`Cliente repetido en la fila ${rep}`); else vistos.set(clave, n)
    let ruta_id = c?.ruta_id ?? null
    if (o.ruta && !err.length) { const k = norm(o.ruta); let id = rutasMap.get(k); if (!id) { id = crypto.randomUUID(); rutasMap.set(k, id); rutas.push({ id, nombre: String(o.ruta) }) } ruta_id = id }
    return { n, clave: ident, nombre: nom || c?.nombre || '', nuevo: !c, errores: err, datos: { id: c?.id ?? crypto.randomUUID(), nombre: nom || c?.nombre, identificacion: ident || c?.identificacion || '', telefono: String(o.telefono ?? c?.telefono ?? ''), direccion: String(o.direccion ?? c?.direccion ?? ''), ruta_id,
      limite_credito: lim ?? c?.limite_credito ?? 0, dias_credito: dias ?? c?.dias_credito ?? 0, activo: c?.activo ?? true } }
  }) }
}

/** Envía en grupos. Cada grupo entra completo o no entra, y reintentar no duplica porque los id ya están fijados. */
export async function aplicar(clase: Clase, r: Revision, fijar: boolean, avance: (n: number) => void) {
  const l = r.filas.filter((f) => !f.errores.length)
  for (let i = 0; i < l.length; i += 250) {
    const p = l.slice(i, i + 250).map((f) => f.datos)
    try { await (clase === 'productos' ? rpc('importar_productos', { p, p_fijar: fijar }) : rpc('importar_clientes', { p, p_rutas: i === 0 ? r.rutas : [] })) }
    catch (e) { await sincronizar(); throw new Error(`${(e as Error).message}. Se guardaron ${i} de ${l.length}; puede volver a intentarlo sin duplicar`) }
    avance(Math.min(i + 250, l.length))
  }
  await sincronizar()
}

export const plantilla = (c: Clase) => c === 'productos'
  ? exportar('Plantilla_inventario_Alice.xlsx', [{ hoja: 'Productos', titulos: TITULOS_PRODUCTO, filas: [], ancho: 19 }, { hoja: 'Ejemplo', titulos: TITULOS_PRODUCTO, ancho: 19, filas: [['AR5', 'Arroz 5 lb', 'Granos', 'Bolsa', 98, 125, 200, 20, 'Sí'], ['FR2', 'Frijol rojo 2 lb', 'Granos', 'Bolsa', 52, 68.5, 150, 15, 'No']] }])
  : exportar('Plantilla_clientes_Alice.xlsx', [{ hoja: 'Clientes', titulos: TITULOS_CLIENTE, filas: [], ancho: 22 }, { hoja: 'Ejemplo', titulos: TITULOS_CLIENTE, ancho: 22, filas: [['Pulpería El Centro', '001-010180-0001A', '+505 8888 8888', 'Frente al parque', 'Ruta Norte', 5000, 15], ['Miscelánea Rosa', '', '8777 7777', 'Barrio Sur', 'Ruta Sur', 0, 0]] }])
