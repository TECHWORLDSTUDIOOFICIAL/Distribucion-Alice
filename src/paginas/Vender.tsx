import { useEffect, useMemo, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { CircleCheck, MessageCircle, Minus, Plus, Printer, ShoppingCart, Trash2, User, UserPlus, X, ChevronRight } from 'lucide-react'
import { db, puede, yo, type Cliente, type Condicion, type Metodo, type Producto, type Venta } from '../lib/db'
import { crearVenta } from '../lib/sync'
import { cant, coincide, dia, dinero, fecha, METODOS, r2, sumarDias, totales } from '../lib/formato'
import { docVenta, imprimir, whatsapp } from '../lib/imprimir'
import { avisar, Buscar, Campo, Segmento, useAccion, useConfig, Vacio, Ventana } from '../ui'
import { EditarCliente } from './Clientes'

interface Renglon { producto_id: string; cantidad: string; precio: number }
interface Borrador { tipo: 'factura' | 'pedido'; cliente_id: string; condicion: Condicion; metodo: Metodo; descuento: string; notas: string; pedido_id: string | null; autorizado: number; items: Renglon[] }
const vacio: Borrador = { tipo: 'factura', cliente_id: '', condicion: 'contado', metodo: 'efectivo', descuento: '', notas: '', pedido_id: null, autorizado: 0, items: [] }

// El borrador sobrevive si el celular cierra la app a media venta.
const clave = () => `alice.borrador.${yo.id}`
const leer = (): Borrador => { try { return { ...vacio, ...JSON.parse(localStorage.getItem(clave()) ?? '{}') } } catch { return vacio } }

export default function Vender() {
  const cfg = useConfig(); const admin = yo.rol === 'admin'; const ir = useNavigate()
  const [par, setPar] = useSearchParams()
  const [b, setB] = useState<Borrador>(leer)
  const [q, setQ] = useState(''); const [cat, setCat] = useState('')
  const [abierto, setAbierto] = useState(false); const [eligiendo, setEligiendo] = useState(false)
  const [hecha, setHecha] = useState<Venta | null>(null)
  const [ocupado, correr] = useAccion()
  const productos = useLiveQuery(() => db.productos.toArray(), [], [])
  const clientes = useLiveQuery(() => db.clientes.toArray(), [], [])
  const deuda = useLiveQuery(async () => b.cliente_id ? (await db.ventas.where('cliente_id').equals(b.cliente_id).toArray()).filter((v) => v.tipo === 'factura' && v.estado === 'emitida').reduce((s, v) => s + v.saldo, 0) : 0, [b.cliente_id], 0)
  const cambiar = (p: Partial<Borrador>) => setB((x) => ({ ...x, ...p }))
  useEffect(() => localStorage.setItem(clave(), JSON.stringify(b)), [b])

  useEffect(() => {
    const pid = par.get('pedido'), cid = par.get('cliente')
    if (!pid && !cid) return
    setPar({}, { replace: true })
    if (cid) { setB((x) => (x.pedido_id ? { ...vacio, cliente_id: cid } : { ...x, cliente_id: cid })); return }
    void db.ventas.get(pid!).then((p) => {
      if (!p || p.estado !== 'aprobado') { avisar('Este pedido no está aprobado', true); return }
      setB({ tipo: 'factura', cliente_id: p.cliente_id, condicion: p.condicion, metodo: p.metodo, descuento: p.descuento_pct ? String(p.descuento_pct) : '', notas: p.notas, pedido_id: p.id, autorizado: p.total,
        items: p.items.map((i) => ({ producto_id: i.producto_id, cantidad: String(i.cantidad), precio: i.precio })) })
      setAbierto(true)
    })
  }, [par, setPar])

  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos])
  const activos = useMemo(() => productos.filter((p) => p.activo).sort((a, c) => a.nombre.localeCompare(c.nombre)), [productos])
  const cats = useMemo(() => [...new Set(activos.map((p) => p.categoria).filter(Boolean))].sort(), [activos])
  const visibles = activos.filter((p) => (!cat || p.categoria === cat) && coincide(q, p.nombre, p.codigo, p.categoria))
  const cliente = clientes.find((c) => c.id === b.cliente_id)
  // Un renglón cuyo producto aún no se cargó no debe contarse a medias.
  const lineas = b.items.flatMap((i) => { const p = porId.get(i.producto_id); return p ? [{ i: b.pedido_id ? i : { ...i, precio: p.precio }, o: i, p, n: Number(i.cantidad) || 0 }] : [] }) // sin pedido, siempre el precio vigente
  const desc = Number(b.descuento) || 0
  const maxDesc = admin ? 100 : cfg.descuento_max
  const t = totales(lineas.map((l) => ({ cantidad: l.n, precio: l.i.precio, grava: l.p.grava })), desc, cfg.impuesto_pct)
  const tipo = b.pedido_id || !puede('preventa') ? 'factura' : puede('facturar') ? b.tipo : 'pedido'
  const condicion = b.pedido_id || puede('credito') ? b.condicion : 'contado'
  const factura = tipo === 'factura'
  const credito = condicion === 'credito'
  const disponible = cliente ? r2(cliente.limite_credito - deuda) : 0
  const excede = credito && !!cliente && t.total > disponible
  // Al aprobar un pedido, el administrador autoriza ese monto aunque pase del límite.
  const permitido = puede('limites') || !factura || (!!b.pedido_id && t.total <= b.autorizado)
  const sinStock = factura ? lineas.filter((l) => l.n > l.p.stock) : []

  const poner = (p: Producto, n: number) => setB((x) => {
    const e = x.items.find((i) => i.producto_id === p.id)
    if (!e) return { ...x, items: [...x.items, { producto_id: p.id, cantidad: String(n), precio: p.precio }] }
    const c = Math.round(((Number(e.cantidad) || 0) + n) * 1000) / 1000
    return { ...x, items: c <= 0 ? x.items.filter((i) => i !== e) : x.items.map((i) => (i === e ? { ...i, cantidad: String(c) } : i)) }
  })
  const limpiar = () => { setB({ ...vacio, tipo: b.tipo }); setAbierto(false) }

  const problema = !cliente ? 'Elija un cliente' : !cliente.activo ? 'Este cliente está inactivo' : !lineas.length ? 'Agregue productos' : lineas.length < b.items.length ? 'Hay productos que ya no existen'
    : lineas.some((l) => !(l.n > 0)) ? 'Revise las cantidades' : desc < 0 || desc > maxDesc ? `El descuento máximo es ${maxDesc}%`
    : excede && !permitido ? 'El cliente no tiene crédito suficiente' : ''
  const emitir = () => correr(async () => {
    const v = await crearVenta({
      tipo, cliente: cliente!, condicion, metodo: b.metodo, descuento_pct: desc, impuesto_pct: cfg.impuesto_pct, notas: b.notas.trim(), pedido_id: factura ? b.pedido_id : null,
      items: lineas.map(({ i, p, n }) => ({ producto_id: p.id, descripcion: p.nombre, unidad: p.unidad, cantidad: n, precio: i.precio, grava: p.grava })),
    })
    limpiar(); setHecha(v)
  })

  return <>
    <div className="cabeza"><h1>{b.pedido_id ? 'Facturar pedido' : factura ? 'Nueva venta' : 'Nuevo pedido'}</h1>
      {b.pedido_id ? <button className="boton" onClick={limpiar}><X size={17} />Cancelar</button>
        : puede('facturar') && puede('preventa') && <Segmento nombre="Tipo de venta" v={b.tipo} set={(tipo) => cambiar({ tipo })} op={[['factura', 'Factura'], ['pedido', 'Preventa']]} />}</div>
    <div className="vender">
      <section>
        <Buscar q={q} set={setQ} t="Buscar producto o código" />
        {cats.length > 1 && <div className="fichas"><button className="ficha" aria-pressed={!cat} onClick={() => setCat('')}>Todos</button>{cats.map((c) => <button key={c} className="ficha" aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}</div>}
        {visibles.length ? <div className="catalogo">{visibles.slice(0, 120).map((p) => {
          const en = b.items.find((i) => i.producto_id === p.id)
          return <button key={p.id} className={`prod ${en ? 'puesto' : ''}`} onClick={() => poner(p, 1)}>
            {en && <span className="globo">{cant(Number(en.cantidad) || 0)}</span>}
            <span><span className="fuerte">{p.nombre}</span><br /><span className="suave chico">{p.codigo}</span></span>
            <span><b className="num">{dinero(p.precio)}</b><br /><span className="chico" style={{ color: p.stock <= 0 ? 'var(--rojo)' : 'var(--tinta2)' }}>{p.stock <= 0 ? 'Sin existencia' : `${cant(p.stock)} ${p.unidad}`}</span></span></button>
        })}{visibles.length > 120 && <p className="suave chico">Hay {visibles.length - 120} productos más. Use el buscador.</p>}</div> : <Vacio>{activos.length ? 'Ningún producto coincide con la búsqueda.' : 'Todavía no hay productos en el inventario.'}</Vacio>}
      </section>

      <aside className={`tarjeta carrito ${abierto ? 'abierto' : ''}`} aria-label="Detalle de la venta">
        <div className="fila entre soloMovil"><h2>{factura ? 'Factura' : 'Preventa'}</h2><button className="icono" onClick={() => setAbierto(false)} aria-label="Volver al catálogo"><X size={22} /></button></div>
        <button className={`elegir ${cliente ? '' : 'falta'}`} disabled={!!b.pedido_id} onClick={() => setEligiendo(true)}><User size={20} /><span className="crece">
          {cliente ? <><span className="fuerte">{cliente.nombre}</span><br /><span className="suave chico">{deuda > 0 ? `Debe ${dinero(deuda)}` : cliente.direccion || 'Sin deuda'}</span></> : <span className="fuerte">Elegir cliente</span>}</span><ChevronRight size={18} /></button>
        {lineas.length ? <div>{lineas.map(({ i, o, p, n }) => (
          <div className="renglon" key={p.id}>
            <span className="fuerte">{p.nombre}</span><button className="icono" style={{ width: 30, height: 30, justifySelf: 'end' }} aria-label={`Quitar ${p.nombre}`} onClick={() => cambiar({ items: b.items.filter((x) => x !== o) })}><Trash2 size={17} /></button>
            <div className="fila envuelve" style={{ gap: 6 }}><div className="pasos"><button className="icono" aria-label="Menos" onClick={() => poner(p, -1)}><Minus size={16} /></button>
              <input aria-label={`Cantidad de ${p.nombre}`} inputMode="decimal" value={i.cantidad} onFocus={(e) => e.target.select()} onChange={(e) => { const c = e.target.value.replace(',', '.'); if (/^\d*\.?\d{0,3}$/.test(c)) cambiar({ items: b.items.map((x) => (x === o ? { ...x, cantidad: c } : x)) }) }} />
              <button className="icono" aria-label="Más" onClick={() => poner(p, 1)}><Plus size={16} /></button></div><span className="suave chico num">× {dinero(i.precio)}</span></div>
            <b className="num" style={{ alignSelf: 'center' }}>{dinero(r2(n * i.precio))}</b>
          </div>))}</div> : <Vacio><ShoppingCart size={26} />Toque un producto para agregarlo.</Vacio>}
        {lineas.length > 0 && <>
          {(b.pedido_id || puede('credito')) && <Segmento nombre="Condición" v={condicion} set={(condicion) => cambiar({ condicion })} op={[['contado', 'Contado'], ['credito', 'Crédito']]} />}
          {credito ? cliente && <div className={`nota ${excede ? 'malo' : 'info'}`}>Crédito disponible: <b>{dinero(disponible)}</b>. Vence el {fecha(sumarDias(cliente.dias_credito))}.{excede && (!factura ? ' Este pedido supera el límite; el administrador decidirá si lo aprueba.' : permitido ? ' Esta venta supera el límite; quedará marcada para revisión.' : ' Esta venta supera el límite.')}</div>
            : factura && <Segmento nombre="Forma de pago" v={b.metodo} set={(metodo) => cambiar({ metodo })} op={Object.entries(METODOS) as [Metodo, string][]} />}
          <div className={maxDesc > 0 ? 'rejilla2 fija' : ''}>{maxDesc > 0 && <Campo t="Descuento %" inputMode="decimal" value={b.descuento} placeholder="0" onChange={(e) => { const c = e.target.value.replace(',', '.'); if (/^\d*\.?\d{0,2}$/.test(c)) cambiar({ descuento: c }) }} />}
            <Campo t="Nota" value={b.notas} maxLength={200} placeholder="Opcional" onChange={(e) => cambiar({ notas: e.target.value })} /></div>
          {sinStock.length > 0 && <div className="nota">Existencia insuficiente: {sinStock.map((l) => `${l.p.nombre} (${cant(l.p.stock)})`).join(', ')}. Confirme que tiene el producto en mano.</div>}
          <div className="sumas"><span className="suave">Subtotal</span><span className="num der">{dinero(t.subtotal)}</span>
            {t.descuento > 0 && <><span className="suave">Descuento</span><span className="num der">-{dinero(t.descuento)}</span></>}
            {t.impuesto > 0 && <><span className="suave">{cfg.impuesto_nombre} {cfg.impuesto_pct}%</span><span className="num der">{dinero(t.impuesto)}</span></>}
            <span className="total">Total</span><span className="total num der">{dinero(t.total)}</span></div>
          <button className="boton pri grande" disabled={!!problema || ocupado} onClick={emitir}>{problema || (factura ? 'Emitir factura' : 'Guardar pedido')}</button>
          {!b.pedido_id && <button className="enlace chico" onClick={limpiar}>Vaciar venta</button>}
        </>}
      </aside>
    </div>
    {b.items.length > 0 && !abierto && <button className="boton pri verCarrito" onClick={() => setAbierto(true)}><span className="fila"><ShoppingCart size={20} />{b.items.length} productos</span><b className="num">{dinero(t.total)}</b></button>}
    {eligiendo && <ElegirCliente clientes={clientes} cerrar={() => setEligiendo(false)} elegir={(c) => { cambiar({ cliente_id: c.id }); setEligiendo(false) }} />}
    {hecha && <Ventana titulo={hecha.tipo === 'factura' ? 'Factura emitida' : 'Pedido guardado'} cerrar={() => setHecha(null)} pie={<><button className="boton" onClick={() => ir(`/ventas?doc=${hecha.id}`)}>Ver detalle</button><button className="boton pri" onClick={() => setHecha(null)}>Nueva venta</button></>}>
      <div className="vacio" style={{ padding: 8, color: 'inherit' }}><CircleCheck size={52} color="var(--verde)" /><h2>{hecha.numero}</h2><b className="num" style={{ fontSize: '1.9rem' }}>{dinero(hecha.total)}</b><span className="suave">{hecha.cliente_nombre} · {hecha.condicion === 'credito' ? 'Crédito' : 'Contado'} · {fecha(dia(hecha.fecha))}</span></div>
      <div className="rejilla2 fija"><button className="boton" onClick={() => imprimir(docVenta(hecha, cfg, yo.nombre, clientes.find((c) => c.id === hecha.cliente_id)), cfg)}><Printer size={18} />Imprimir</button>
        <button className="boton" onClick={() => whatsapp(hecha, cfg, clientes.find((c) => c.id === hecha.cliente_id)?.telefono)}><MessageCircle size={18} />WhatsApp</button></div>
    </Ventana>}
  </>
}

function ElegirCliente({ clientes, cerrar, elegir }: { clientes: Cliente[]; cerrar: () => void; elegir: (c: Cliente) => void }) {
  const [q, setQ] = useState(''); const [ruta, setRuta] = useState(''); const [nuevo, setNuevo] = useState(false)
  const rutas = useLiveQuery(() => db.rutas.toArray(), [], [])
  const l = clientes.filter((c) => c.activo && (!ruta || c.ruta_id === ruta) && coincide(q, c.nombre, c.telefono, c.identificacion, c.direccion)).sort((a, b) => a.nombre.localeCompare(b.nombre))
  if (nuevo) return <EditarCliente cerrar={() => setNuevo(false)} listo={elegir} />
  return <Ventana titulo="Elegir cliente" cerrar={cerrar} pie={puede('clientes') && <button className="boton" onClick={() => setNuevo(true)}><UserPlus size={18} />Cliente nuevo</button>}>
    <div className="fila envuelve"><Buscar q={q} set={setQ} t="Buscar cliente" />{rutas.some((r) => r.activo) && <select className="ent" style={{ width: 'auto' }} aria-label="Ruta" value={ruta} onChange={(e) => setRuta(e.target.value)}><option value="">Todas las rutas</option>{rutas.filter((r) => r.activo).map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select>}</div>
    {l.length ? <div className="lista">{l.slice(0, 80).map((c) => <button key={c.id} onClick={() => elegir(c)}><span className="crece"><span className="fuerte">{c.nombre}</span><br /><span className="suave chico">{[c.telefono, c.direccion].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</span></span><ChevronRight size={18} /></button>)}</div>
      : <Vacio>{clientes.length ? 'Ningún cliente coincide.' : 'Todavía no hay clientes. Agregue el primero.'}</Vacio>}
  </Ventana>
}
