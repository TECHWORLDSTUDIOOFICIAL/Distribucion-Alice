import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, Pencil, Plus } from 'lucide-react'
import { db, puede, type Producto } from '../lib/db'
import { sincronizar } from '../lib/sync'
import { rpc, supabase } from '../lib/supabase'
import { cant, coincide, dinero, fecha, hora } from '../lib/formato'
import { Buscar, Campo, Segmento, Tabla, useAccion, Vacio, Ventana } from '../ui'
import { BotonExportar, BotonImportar } from './Excel'
import { MOVIMIENTO } from '../lib/informes'

export default function Inventario() {
  const admin = puede('inventario'), costos = puede('costos'); const [par] = useSearchParams()
  const [q, setQ] = useState(par.get('q') ?? ''); const [bajo, setBajo] = useState(false)
  const [edita, setEdita] = useState<Producto | 'nuevo' | null>(null); const [mueve, setMueve] = useState<Producto | null>(null)
  const d = useLiveQuery(async () => ({ p: await db.productos.toArray(), c: new Map((await db.costos.toArray()).map((x) => [x.producto_id, x.costo])) }))
  if (!d) return null
  const act = d.p.filter((p) => p.activo); const l = d.p.filter((p) => (admin || p.activo) && (!bajo || (p.activo && p.stock <= p.stock_min)) && coincide(q, p.nombre, p.codigo, p.categoria)).sort((a, b) => a.nombre.localeCompare(b.nombre))
  const positivo = (p: Producto) => Math.max(0, p.stock)
  return <>
    <div className="cabeza"><h1>Inventario</h1><div className="fila envuelve">{admin && <BotonImportar clase="productos" />}<BotonExportar modulo="inventario" />{admin && <button className="boton pri" onClick={() => setEdita('nuevo')}><Plus size={18} />Producto nuevo</button>}</div></div>
    {admin && <div className="cifras"><div className="tarjeta cifra"><span className="suave">Productos activos</span><b>{act.length}</b><span className="suave chico">{act.filter((p) => p.stock <= p.stock_min).length} con existencia baja</span></div>
      {costos && <div className="tarjeta cifra"><span className="suave">Valor al costo</span><b className="num">{dinero(act.reduce((s, p) => s + positivo(p) * (d.c.get(p.id) ?? 0), 0))}</b></div>}
      <div className="tarjeta cifra"><span className="suave">Valor a precio de venta</span><b className="num">{dinero(act.reduce((s, p) => s + positivo(p) * p.precio, 0))}</b></div></div>}
    <div className="fila envuelve" style={{ marginBottom: 14 }}><Buscar q={q} set={setQ} t="Buscar producto, código o categoría" /><button className="ficha" aria-pressed={bajo} onClick={() => setBajo(!bajo)}>Existencia baja</button></div>
    <Tabla filas={l} clave={(p) => p.id} abrir={admin ? setMueve : undefined} vacio={d.p.length ? 'Ningún producto coincide.' : <>Todavía no hay productos.{admin && <button className="boton" onClick={() => setEdita('nuevo')}>Agregar el primero</button>}</>} cols={[
      { t: 'Producto', v: (p) => <span><span className="fuerte">{p.nombre}</span>{!p.activo && <span className="placa" style={{ marginLeft: 8 }}>Inactivo</span>}<br /><span className="suave chico" style={{ fontWeight: 400 }}>{p.codigo}</span></span> }, { t: 'Categoría', v: (p) => p.categoria || '—' },
      ...(costos ? [{ t: 'Costo', der: true, v: (p: Producto) => dinero(d.c.get(p.id) ?? 0) }] : []), { t: 'Precio', der: true, v: (p) => dinero(p.precio) },
      { t: 'Existencia', der: true, v: (p) => <span className={`placa ${p.stock <= 0 ? 'rojo' : p.stock <= p.stock_min ? 'ambar' : 'verde'}`}>{cant(p.stock)} {p.unidad}</span> },
      ...(admin ? [{ t: 'Acciones', acc: true, v: (p: Producto) => <span className="fila"><button className="boton" onClick={(e) => { e.stopPropagation(); setMueve(p) }}><ArrowLeftRight size={16} />Mover</button><button className="icono" aria-label={`Editar ${p.nombre}`} onClick={(e) => { e.stopPropagation(); setEdita(p) }}><Pencil size={17} /></button></span> }] : [])]} />
    {edita && <EditarProducto p={edita === 'nuevo' ? undefined : edita} costo={edita === 'nuevo' ? 0 : d.c.get(edita.id) ?? 0} cats={[...new Set(d.p.map((x) => x.categoria).filter(Boolean))]} cerrar={() => setEdita(null)} />}
    {mueve && <Mover p={mueve} cerrar={() => setMueve(null)} />}
  </>
}

function EditarProducto({ p, costo, cats, cerrar }: { p?: Producto; costo: number; cats: string[]; cerrar: () => void }) {
  const [ocupado, correr] = useAccion()
  // El id se fija al abrir: si la red falla y se reintenta, no se crea el producto dos veces.
  const [id] = useState(() => p?.id ?? crypto.randomUUID())
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void correr(async () => {
      await rpc('guardar_producto', { p: { id, codigo: f.codigo, nombre: f.nombre, categoria: f.categoria, unidad: f.unidad, costo: Number(f.costo) || 0, precio: Number(f.precio) || 0, stock_min: Number(f.minimo) || 0, stock_inicial: Number(f.inicial) || 0, grava: f.grava === 'on', activo: p ? f.activo === 'on' : true } })
      await sincronizar(); cerrar()
    }, 'Producto guardado')
  }
  return <Ventana titulo={p ? 'Editar producto' : 'Producto nuevo'} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" form="f-prod" disabled={ocupado}>Guardar</button></>}>
    <form id="f-prod" className="pila" onSubmit={enviar}>
      <Campo t="Nombre" name="nombre" required autoFocus defaultValue={p?.nombre} />
      <div className="rejilla2 fija"><Campo t="Código" name="codigo" required defaultValue={p?.codigo} /><Campo t="Categoría" name="categoria" list="cats" defaultValue={p?.categoria} /><datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        {puede('costos') && <Campo t="Costo" name="costo" type="number" min="0" step="0.01" defaultValue={p ? costo : ''} />}<Campo t="Precio de venta" name="precio" type="number" min="0" step="0.01" required defaultValue={p?.precio} />
        <Campo t="Unidad" name="unidad" required defaultValue={p?.unidad ?? 'Unidad'} /><Campo t="Existencia mínima" name="minimo" type="number" min="0" step="0.001" defaultValue={p?.stock_min ?? 0} />
        {!p && <Campo t="Existencia inicial" name="inicial" type="number" min="0" step="0.001" defaultValue={0} />}</div>
      <label className="fila"><input type="checkbox" name="grava" defaultChecked={p?.grava ?? true} />Cobra impuesto</label>
      {p && <label className="fila"><input type="checkbox" name="activo" defaultChecked={p.activo} />Producto activo</label>}
    </form></Ventana>
}

interface Mov { id: number; tipo: string; cantidad: number; existencia: number; nota: string; fecha: string; ventas: { numero: string } | null }
function Mover({ p, cerrar }: { p: Producto; cerrar: () => void }) {
  const [ocupado, correr] = useAccion(); const [tipo, setTipo] = useState<'entrada' | 'salida' | 'conteo'>('entrada'); const [c, setC] = useState(''); const [nota, setNota] = useState('')
  const [movs, setMovs] = useState<Mov[] | null>(null)
  useEffect(() => { void supabase.from('movimientos').select('id,tipo,cantidad,existencia,nota,fecha,ventas(numero)').eq('producto_id', p.id).order('id', { ascending: false }).limit(30).then(({ data }) => setMovs(data as unknown as Mov[] | null)) }, [p.id])
  const n = Number(c); const vale = c !== '' && (tipo === 'conteo' ? n >= 0 : n > 0)
  const queda = tipo === 'conteo' ? n : p.stock + (tipo === 'entrada' ? n : -n)
  return <Ventana titulo={p.nombre} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" disabled={!vale || ocupado} onClick={() => correr(async () => { await rpc('ajustar_inventario', { p_producto: p.id, p_tipo: tipo, p_cantidad: n, p_nota: nota.trim() }); await sincronizar(); cerrar() }, 'Inventario actualizado')}>Guardar</button></>}>
    <Segmento nombre="Movimiento" v={tipo} set={setTipo} op={[['entrada', 'Entrada'], ['salida', 'Salida'], ['conteo', 'Conteo']]} />
    <Campo t={tipo === 'conteo' ? 'Cantidad contada' : 'Cantidad'} type="number" min="0" step="0.001" autoFocus value={c} onChange={(e) => setC(e.target.value)} ayuda={`Hay ${cant(p.stock)} ${p.unidad}${vale ? ` · quedará en ${cant(queda)}` : ''}`} />
    <Campo t="Motivo" value={nota} placeholder={tipo === 'entrada' ? 'Compra a proveedor' : tipo === 'salida' ? 'Producto dañado' : 'Conteo mensual'} onChange={(e) => setNota(e.target.value)} />
    <h2>Movimientos recientes</h2>{movs?.length ? <div>{movs.map((m) => <div key={m.id} className="fila entre" style={{ padding: '8px 0', borderBottom: '1px solid var(--linea)' }}><span className="crece">{MOVIMIENTO[m.tipo]} {m.ventas?.numero}<br /><span className="suave chico">{fecha(m.fecha)} {hora(m.fecha)}{m.nota && ` · ${m.nota}`}</span></span><b className="num">{m.cantidad > 0 ? '+' : ''}{cant(m.cantidad)}</b><span className="suave num" style={{ width: 64, textAlign: 'right' }}>{cant(m.existencia)}</span></div>)}</div> : <Vacio>{movs ? 'Sin movimientos.' : 'El historial se ve con internet.'}</Vacio>}
  </Ventana>
}
