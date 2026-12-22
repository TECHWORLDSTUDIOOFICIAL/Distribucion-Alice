import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { MessageCircle, Printer } from 'lucide-react'
import { db, puede, veTodo, yo, type Pago, type Venta } from '../lib/db'
import { sincronizar } from '../lib/sync'
import { rpc } from '../lib/supabase'
import { cant, coincide, dia, dinero, fecha, hora, METODOS, sumarDias } from '../lib/formato'
import { docRecibo, docVenta, imprimir, whatsapp } from '../lib/imprimir'
import { Buscar, Campo, PlacaEnvio, PlacaEstado, Segmento, Tabla, useAccion, useConfig, Vacio, vencida, Ventana } from '../ui'
import { Abonar } from './Cobros'
import { BotonExportar } from './Excel'

export default function Ventas() {
  const [par, setPar] = useSearchParams()
  const ver = par.get('ver') === 'pedido' ? 'pedido' : 'factura'
  const doc = par.get('doc')
  const mover = (p: Record<string, string>) => setPar((x) => { for (const [k, v] of Object.entries(p)) v ? x.set(k, v) : x.delete(k); return x }, { replace: true })
  const [q, setQ] = useState(''); const [est, setEst] = useState('')
  const [de, setDe] = useState(sumarDias(-30)); const [a, setA] = useState(dia())
  const ventas = useLiveQuery(() => db.ventas.orderBy('fecha').reverse().toArray())
  if (!ventas) return null
  const pasa: Record<string, (v: Venta) => boolean> = {
    contado: (v) => v.estado !== 'anulado' && v.condicion === 'contado', credito: (v) => v.estado !== 'anulado' && v.condicion === 'credito', vencida,
    revisar: (v) => !!v.alerta && v.estado !== 'anulado', pendiente: (v) => v.estado === 'pendiente', aprobado: (v) => v.estado === 'aprobado', facturado: (v) => v.estado === 'facturado', anulado: (v) => v.estado === 'anulado',
  }
  const op = ver === 'factura' ? [['contado', 'Contado'], ['credito', 'Crédito'], ['vencida', 'Vencidas'], ['revisar', 'Por revisar'], ['anulado', 'Anuladas']] : [['pendiente', 'Por aprobar'], ['aprobado', 'Aprobados'], ['facturado', 'Facturados'], ['anulado', 'Anulados']]
  const l = ventas.filter((v) => v.tipo === ver && (veTodo() || v.vendedor_id === yo.id || v.creado_por === yo.id) && dia(v.fecha) >= de && dia(v.fecha) <= a && (!est || pasa[est](v)) && coincide(q, v.numero, v.cliente_nombre))
  return <>
    <div className="cabeza"><h1>Ventas</h1><div className="fila envuelve"><BotonExportar modulo={ver === 'factura' ? 'ventas' : 'preventa'} /><Segmento nombre="Documentos" v={ver} set={(v) => { setEst(''); mover({ ver: v }) }} op={[['factura', 'Facturas'], ['pedido', 'Preventa']]} /></div></div>
    <div className="fila envuelve" style={{ marginBottom: 14 }}><Buscar q={q} set={setQ} t="Buscar número o cliente" />
      <select className="ent" style={{ width: 'auto' }} aria-label="Estado" value={est} onChange={(e) => setEst(e.target.value)}><option value="">Todos los estados</option>{op.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <div className="fila"><input className="ent" type="date" aria-label="Desde" value={de} max={a} onChange={(e) => e.target.value && setDe(e.target.value)} /><input className="ent" type="date" aria-label="Hasta" value={a} min={de} onChange={(e) => e.target.value && setA(e.target.value)} /></div></div>
    <Tabla filas={l} clave={(v) => v.id} abrir={(v) => mover({ doc: v.id })} vacio={<>No hay {ver === 'factura' ? 'facturas' : 'pedidos'} con estos filtros.<Link className="boton" to="/vender">Nueva venta</Link></>} cols={[
      { t: 'Número', v: (v) => <span className="fuerte num">{v.numero}</span> }, { t: 'Cliente', v: (v) => v.cliente_nombre }, { t: 'Fecha', v: (v) => <span className="num">{fecha(v.fecha)} <span className="suave">{hora(v.fecha)}</span></span> },
      { t: 'Estado', v: (v) => <span className="fila envuelve" style={{ gap: 5 }}><PlacaEstado v={v} /><PlacaEnvio e={v.envio} />{v.alerta && v.estado !== 'anulado' && <span className="placa rojo">Revisar</span>}</span> },
      { t: 'Total', der: true, v: (v) => <b>{dinero(v.total)}</b> }]} />
    <p className="suave chico" style={{ marginTop: 10 }}>{l.length} documentos · {dinero(l.filter((v) => v.estado !== 'anulado').reduce((s, v) => s + v.total, 0))} sin contar anulados</p>
    {doc && <Detalle id={doc} cerrar={() => mover({ doc: '' })} />}
  </>
}

export function Detalle({ id, cerrar }: { id: string; cerrar: () => void }) {
  const cfg = useConfig(); 
  const [ocupado, correr] = useAccion()
  const [anular, setAnular] = useState<null | 'venta' | Pago>(null); const [motivo, setMotivo] = useState(''); const [abonar, setAbonar] = useState(false)
  const d = useLiveQuery(async () => {
    const v = await db.ventas.get(id); if (!v) return null
    const [c, p, pagos, pedido] = await Promise.all([db.clientes.get(v.cliente_id), db.perfiles.toArray(), db.pagos.where('venta_id').equals(id).sortBy('fecha'), v.pedido_id ? db.ventas.get(v.pedido_id) : undefined])
    return { v, c, pagos, pedido, nombre: (u: string) => p.find((x) => x.id === u)?.nombre ?? '' }
  }, [id])
  if (d === undefined) return null
  if (!d) return <Ventana titulo="Documento" cerrar={cerrar}><Vacio>Este documento no está en este equipo. Sincronice e intente de nuevo.</Vacio></Ventana>
  const { v, c, pagos, pedido, nombre } = d
  // Las acciones del administrador cambian el servidor primero y luego se refrescan aquí.
  const servidor = (f: string, args: object, ok: string) => correr(async () => { await rpc(f, args); await sincronizar(); setAnular(null); setMotivo('') }, ok)
  const factura = v.tipo === 'factura'
  if (anular) return <Ventana titulo={anular === 'venta' ? `Anular ${v.numero}` : `Anular recibo ${anular.numero}`} cerrar={() => setAnular(null)} pie={<><button className="boton" onClick={() => setAnular(null)}>Volver</button>
    <button className="boton rojo" disabled={ocupado || (anular === 'venta' && !motivo.trim())} onClick={() => anular === 'venta' ? servidor(factura ? 'anular_factura' : 'resolver_pedido', factura ? { p_id: v.id, p_motivo: motivo } : { p_id: v.id, p_aprobar: false, p_motivo: motivo }, 'Documento anulado') : servidor('anular_pago', { p_id: anular.id }, 'Recibo anulado')}>Anular</button></>}>
    <p>{anular !== 'venta' ? `Se devolverán ${dinero(anular.monto)} al saldo de la factura.` : factura ? 'Los productos volverán al inventario y la factura quedará en cero. Si venía de un pedido, el pedido se podrá facturar de nuevo. No se puede deshacer.' : 'El pedido no se podrá facturar. No se puede deshacer.'}</p>
    {anular === 'venta' && <Campo t="Motivo" value={motivo} autoFocus onChange={(e) => setMotivo(e.target.value)} />}</Ventana>
  return <Ventana ancha titulo={`${factura ? 'Factura' : 'Pedido'} ${v.numero}`} cerrar={cerrar} pie={<>
    {puede(factura ? 'anular' : 'aprobar') && !v.envio && (factura ? v.estado === 'emitida' : v.estado === 'pendiente' || v.estado === 'aprobado') && <button className="boton rojo" onClick={() => setAnular('venta')}>Anular</button>}
    <button className="boton" onClick={() => whatsapp(v, cfg, c?.telefono)}><MessageCircle size={18} />WhatsApp</button>
    <button className="boton" onClick={() => imprimir(docVenta(v, cfg, nombre(v.vendedor_id), c), cfg)}><Printer size={18} />Imprimir</button>
    {puede('cobrar') && factura && v.estado === 'emitida' && v.saldo > 0 && <button className="boton pri" onClick={() => setAbonar(true)}>Registrar abono</button>}
    {puede('aprobar') && !factura && v.estado === 'pendiente' && !v.envio && <button className="boton pri" disabled={ocupado} onClick={() => servidor('resolver_pedido', { p_id: v.id, p_aprobar: true }, 'Pedido aprobado')}>Aprobar</button>}
    {puede('facturar') && !factura && v.estado === 'aprobado' && <Link className="boton pri" to={`/vender?pedido=${v.id}`}>Facturar</Link>}</>}>
    <div className="fila envuelve"><PlacaEstado v={v} /><PlacaEnvio e={v.envio} /></div>
    {v.alerta && <div className="nota malo fila entre envuelve"><span>{v.alerta}</span>{puede('anular') && <button className="boton" disabled={ocupado} onClick={() => servidor('marcar_revisada', { p_id: v.id }, 'Marcada como revisada')}>Ya la revisé</button>}</div>}
    {v.motivo_anulacion && <div className="nota malo">Motivo: {v.motivo_anulacion}</div>}
    <div className="rejilla2 fija"><div><span className="suave chico">Cliente</span><div className="fuerte">{v.cliente_nombre}</div></div><div><span className="suave chico">Vendedor</span><div>{nombre(v.vendedor_id)}</div></div>
      <div><span className="suave chico">Fecha</span><div>{fecha(v.fecha)} {hora(v.fecha)}</div></div><div><span className="suave chico">{v.condicion === 'credito' ? 'Vence' : 'Pago'}</span><div>{v.condicion === 'credito' ? (v.vence ? fecha(v.vence) : '') : METODOS[v.metodo]}</div></div></div>
    {pedido && <span className="suave chico">Viene del pedido {pedido.numero}</span>}
    <div className="lista">{v.items.map((i) => <div key={i.linea} className="fila entre" style={{ padding: '10px 0', borderBottom: '1px solid var(--linea)' }}><span className="crece">{i.descripcion}<br /><span className="suave chico">{cant(i.cantidad)} {i.unidad} × {dinero(i.precio)}</span></span><b className="num">{dinero(i.total)}</b></div>)}</div>
    <div className="sumas"><span className="suave">Subtotal</span><span className="num der">{dinero(v.subtotal)}</span>{v.descuento > 0 && <><span className="suave">Descuento {v.descuento_pct}%</span><span className="num der">-{dinero(v.descuento)}</span></>}
      {v.impuesto > 0 && <><span className="suave">{cfg.impuesto_nombre} {v.impuesto_pct}%</span><span className="num der">{dinero(v.impuesto)}</span></>}<span className="total">Total</span><span className="total num der">{dinero(v.total)}</span>
      {factura && v.condicion === 'credito' && v.estado === 'emitida' && <><span className="fuerte">Saldo</span><b className="num der">{dinero(v.saldo)}</b></>}</div>
    {v.notas && <div className="nota info">{v.notas}</div>}
    {pagos.length > 0 && <div><h2>Abonos</h2><div className="lista">{pagos.map((p) => <div key={p.id} className="fila entre" style={{ padding: '8px 0' }}><span className="crece" style={{ textDecoration: p.anulado ? 'line-through' : '' }}>{p.numero} · {fecha(p.fecha)}<br /><span className="suave chico">{METODOS[p.metodo]} · {nombre(p.creado_por)}</span></span><PlacaEnvio e={p.envio} /><b className="num">{dinero(p.monto)}</b>
      <button className="icono" aria-label="Imprimir recibo" onClick={() => imprimir(docRecibo(p, v, cfg, nombre(p.creado_por), null), cfg)}><Printer size={17} /></button>{puede('anular') && !p.anulado && !p.envio && <button className="enlace chico" onClick={() => setAnular(p)}>Anular</button>}</div>)}</div></div>}
    {abonar && <Abonar venta={v} cerrar={() => setAbonar(false)} />}
  </Ventana>
}
