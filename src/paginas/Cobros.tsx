import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CircleCheck, Printer } from 'lucide-react'
import { db, puede, veTodo, yo, type Metodo, type Pago, type Venta } from '../lib/db'
import { crearPago } from '../lib/sync'
import { coincide, dinero, fecha, hora, METODOS, r2 } from '../lib/formato'
import { docRecibo, imprimir } from '../lib/imprimir'
import { Buscar, Campo, PlacaEnvio, PlacaEstado, Segmento, Tabla, useAccion, useConfig, vencida, Ventana } from '../ui'
import { Detalle } from './Ventas'
import { BotonExportar } from './Excel'

export default function Cobros() {
  const cfg = useConfig()
  const [ver, setVer] = useState<'cobrar' | 'recibos'>('cobrar'); const [q, setQ] = useState(''); const [solo, setSolo] = useState(false)
  const [abono, setAbono] = useState<Venta | null>(null); const [doc, setDoc] = useState('')
  const d = useLiveQuery(async () => ({ v: await db.ventas.toArray(), p: await db.pagos.orderBy('fecha').reverse().toArray(), u: await db.perfiles.toArray() }))
  if (!d) return null
  const abiertas = d.v.filter((v) => v.tipo === 'factura' && v.estado === 'emitida' && v.saldo > 0)
  const l = abiertas.filter((v) => (!solo || vencida(v)) && coincide(q, v.cliente_nombre, v.numero)).sort((a, b) => (a.vence ?? '').localeCompare(b.vence ?? ''))
  const porId = new Map(d.v.map((v) => [v.id, v]))
  const nombre = (id: string) => d.u.find((x) => x.id === id)?.nombre ?? ''
  const recibos = d.p.filter((p) => (veTodo() || p.creado_por === yo.id) && coincide(q, p.numero, porId.get(p.venta_id)?.cliente_nombre ?? ''))
  const suma = (x: Venta[]) => x.reduce((s, v) => s + v.saldo, 0)
  return <>
    <div className="cabeza"><h1>Cobros</h1><div className="fila envuelve"><BotonExportar modulo="cobros" /><Segmento nombre="Vista" v={ver} set={setVer} op={[['cobrar', 'Por cobrar'], ['recibos', 'Recibos']]} /></div></div>
    {ver === 'cobrar' && <div className="cifras"><div className="tarjeta cifra"><span className="suave">Total por cobrar</span><b className="num">{dinero(suma(abiertas))}</b><span className="suave chico">{abiertas.length} facturas</span></div>
      <div className="tarjeta cifra"><span className="suave">Vencido</span><b className="num">{dinero(suma(abiertas.filter(vencida)))}</b><span className="suave chico">{abiertas.filter(vencida).length} facturas</span></div></div>}
    <div className="fila envuelve" style={{ marginBottom: 14 }}><Buscar q={q} set={setQ} t="Buscar cliente o número" />{ver === 'cobrar' && <button className="ficha" aria-pressed={solo} onClick={() => setSolo(!solo)}>Solo vencidas</button>}</div>
    {ver === 'cobrar' ? <Tabla filas={l} clave={(v) => v.id} abrir={(v) => setDoc(v.id)} vacio="No hay facturas pendientes de cobro." cols={[
      { t: 'Cliente', v: (v) => <span className="fuerte">{v.cliente_nombre}</span> }, { t: 'Factura', v: (v) => <span className="num">{v.numero}</span> }, { t: 'Vence', v: (v) => <span className="num">{v.vence && fecha(v.vence)}</span> },
      { t: 'Estado', v: (v) => <span className="fila envuelve" style={{ gap: 5 }}><PlacaEstado v={v} /><PlacaEnvio e={v.envio} /></span> }, { t: 'Total', der: true, v: (v) => dinero(v.total) }, { t: 'Saldo', der: true, v: (v) => <b>{dinero(v.saldo)}</b> },
      { t: 'Acción', acc: true, v: (v) => puede('cobrar') ? <button className="boton" onClick={(e) => { e.stopPropagation(); setAbono(v) }}>Abonar</button> : null }]} />
      : <Tabla filas={recibos} clave={(p) => p.id} vacio="Todavía no hay recibos." cols={[
        { t: 'Recibo', v: (p) => <span className="fuerte num" style={{ textDecoration: p.anulado ? 'line-through' : '' }}>{p.numero}</span> }, { t: 'Cliente', v: (p) => porId.get(p.venta_id)?.cliente_nombre }, { t: 'Factura', v: (p) => <span className="num">{porId.get(p.venta_id)?.numero}</span> },
        { t: 'Fecha', v: (p) => <span className="num">{fecha(p.fecha)} {hora(p.fecha)}</span> }, { t: 'Pago', v: (p) => METODOS[p.metodo] }, { t: 'Estado', v: (p) => p.anulado ? <span className="placa rojo">Anulado</span> : p.envio ? <PlacaEnvio e={p.envio} /> : <span className="placa verde">Recibido</span> }, { t: 'Monto', der: true, v: (p) => <b>{dinero(p.monto)}</b> },
        { t: 'Imprimir', acc: true, v: (p) => <button className="boton" aria-label={`Imprimir ${p.numero}`} onClick={() => imprimir(docRecibo(p, porId.get(p.venta_id), cfg, nombre(p.creado_por), null), cfg)}><Printer size={17} /></button> }]} />}
    {abono && <Abonar venta={abono} cerrar={() => setAbono(null)} />}
    {doc && <Detalle id={doc} cerrar={() => setDoc('')} />}
  </>
}

export function Abonar({ venta, cerrar }: { venta: Venta; cerrar: () => void }) {
  const cfg = useConfig(); const [ocupado, correr] = useAccion()
  // Se guarda el saldo inicial: al registrar, la factura cambia debajo de esta ventana.
  const [saldo] = useState(venta.saldo)
  const [monto, setMonto] = useState(''); const [metodo, setMetodo] = useState<Metodo>('efectivo'); const [nota, setNota] = useState(''); const [hecho, setHecho] = useState<Pago | null>(null)
  const n = Number(monto) || 0
  if (hecho) return <Ventana titulo="Abono registrado" cerrar={cerrar} pie={<><button className="boton" onClick={() => imprimir(docRecibo(hecho, venta, cfg, yo.nombre, r2(saldo - hecho.monto)), cfg)}><Printer size={18} />Imprimir</button><button className="boton pri" onClick={cerrar}>Listo</button></>}>
    <div className="vacio" style={{ padding: 8, color: 'inherit' }}><CircleCheck size={52} color="var(--verde)" /><h2>{hecho.numero}</h2><b className="num" style={{ fontSize: '1.9rem' }}>{dinero(hecho.monto)}</b><span className="suave">Saldo restante: {dinero(r2(saldo - hecho.monto))}</span></div></Ventana>
  return <Ventana titulo={`Abono a ${venta.numero}`} cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" disabled={ocupado || n <= 0 || n > saldo} onClick={() => correr(async () => setHecho(await crearPago(venta, n, metodo, nota.trim())))}>Registrar</button></>}>
    <div className="fila entre"><span className="fuerte">{venta.cliente_nombre}</span><span>Saldo: <b className="num">{dinero(saldo)}</b></span></div>
    <Campo t="Monto recibido" ayuda={n > saldo ? 'No puede ser mayor que el saldo' : undefined}><span className="fila"><input className="ent" inputMode="decimal" autoFocus value={monto} onChange={(e) => { const c = e.target.value.replace(',', '.'); if (/^\d*\.?\d{0,2}$/.test(c)) setMonto(c) }} /><button type="button" className="boton" onClick={() => setMonto(String(saldo))}>Todo</button></span></Campo>
    <Segmento nombre="Forma de pago" v={metodo} set={setMetodo} op={Object.entries(METODOS) as [Metodo, string][]} />
    <Campo t="Nota" value={nota} placeholder="Opcional" onChange={(e) => setNota(e.target.value)} />
  </Ventana>
}
