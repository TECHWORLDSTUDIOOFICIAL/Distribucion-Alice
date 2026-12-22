import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Download, FileSpreadsheet, FileUp, Upload } from 'lucide-react'
import { db, veTodo, puede } from '../lib/db'
import { exportarModulo, fueraDelEquipo, PERIODOS, rango, type Modulo, type Periodo } from '../lib/informes'
import { aplicar, plantilla, revisar, type Clase, type Revision } from '../lib/importar'
import { dia, fecha } from '../lib/formato'
import { avisar, Campo, useAccion, Ventana } from '../ui'

export function ElegirPeriodo({ de, a, set, inicial = 'hoy' }: { de: string; a: string; set: (de: string, a: string) => void; inicial?: Periodo }) {
  const [p, setP] = useState<Periodo>(inicial)
  return <><div className="fila envuelve" role="group" aria-label="Periodo" style={{ gap: 7 }}>{PERIODOS.map(([k, t]) => <button type="button" key={k} className="ficha" aria-pressed={p === k} onClick={() => { setP(k); if (k !== 'otro') set(...rango(k)) }}>{t}</button>)}</div>
    {p === 'otro' && <div className="rejilla2 fija" style={{ maxWidth: 360 }}><Campo t="Desde" type="date" value={de} max={a} onChange={(e) => e.target.value && set(e.target.value, e.target.value > a ? e.target.value : a)} /><Campo t="Hasta" type="date" value={a} min={de} max={dia()} onChange={(e) => e.target.value && set(e.target.value < de ? e.target.value : de, e.target.value)} /></div>}</>
}

const CONTIENE: Record<Modulo, string> = {
  ventas: 'Resumen, facturas, detalle por producto, ventas por día, vendedor, producto y cliente, y anuladas.', preventa: 'Resumen por estado, pedidos, detalle y total de productos pedidos.',
  cobros: 'Resumen, facturas por cobrar con días de atraso, saldo por cliente, recibos y cierre de caja.', clientes: 'Datos completos, saldo y crédito disponible, compras del periodo, clientes sin compras y cuentas por cobrar.',
  inventario: 'Existencias, movimientos del periodo, productos por reponer y productos vendidos.', general: 'Todo junto: resumen, caja, ventas por día, vendedor, producto y cliente, facturas, recibos y cuentas por cobrar.',
}
export function BotonExportar({ modulo }: { modulo: Modulo }) {
  const [abierto, setAbierto] = useState(false)
  if (!puede('exportar')) return null
  return <><button className="boton" onClick={() => setAbierto(true)}><FileSpreadsheet size={18} />Exportar</button>{abierto && <Exportar modulo={modulo} cerrar={() => setAbierto(false)} />}</>
}
function Exportar({ modulo, cerrar }: { modulo: Modulo; cerrar: () => void }) {
  const admin = veTodo(); const [[de, a], setR] = useState(() => rango('mes')); const [ven, setVen] = useState(''); const [ocupado, correr] = useAccion()
  const us = useLiveQuery(() => db.perfiles.toArray(), [], [])
  return <Ventana titulo="Exportar a Excel" cerrar={cerrar} pie={<><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton pri" disabled={ocupado} onClick={() => correr(async () => { await exportarModulo(modulo, de, a, ven); cerrar() }, 'Excel descargado')}><Download size={18} />{ocupado ? 'Preparando…' : 'Descargar'}</button></>}>
    <ElegirPeriodo de={de} a={a} inicial="mes" set={(x, y) => setR([x, y])} />
    <p className="suave">{fecha(de)}{de !== a && ` al ${fecha(a)}`}</p>
    {admin && <Campo t="Vendedor"><select className="ent" value={ven} onChange={(e) => setVen(e.target.value)}><option value="">Todos</option>{us.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></Campo>}
    <div className="nota info">{CONTIENE[modulo]}</div>
    {fueraDelEquipo(de) && <div className="nota">Este periodo se pide al servidor, así que necesita internet.</div>}
  </Ventana>
}

export function BotonImportar({ clase }: { clase: Clase }) {
  const [abierto, setAbierto] = useState(false)
  return <><button className="boton" onClick={() => setAbierto(true)}><FileUp size={18} />Importar</button>{abierto && <Importar clase={clase} cerrar={() => setAbierto(false)} />}</>
}
function Importar({ clase, cerrar }: { clase: Clase; cerrar: () => void }) {
  const [r, setR] = useState<Revision | null>(null); const [archivo, setArchivo] = useState(''); const [fijar, setFijar] = useState(false); const [hechos, setHechos] = useState(0); const [ocupado, correr] = useAccion()
  const buenas = r?.filas.filter((f) => !f.errores.length) ?? [], malas = r?.filas.filter((f) => f.errores.length) ?? [], nuevas = buenas.filter((f) => f.nuevo).length
  useEffect(() => { if (!ocupado) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f) }, [ocupado])
  const elegir = (f?: File) => f && correr(async () => { setR(null); setR(await revisar(clase, f)); setArchivo(f.name) })
  const guardar = () => correr(async () => { await aplicar(clase, r!, fijar, setHechos); avisar(`${buenas.length} ${clase} importados`); cerrar() })
  return <Ventana ancha titulo={`Importar ${clase === 'productos' ? 'inventario' : 'clientes'}`} cerrar={() => !ocupado && cerrar()} pie={<><button className="boton" disabled={ocupado} onClick={cerrar}>Cancelar</button><button className="boton pri" disabled={ocupado || !buenas.length} onClick={guardar}><Upload size={18} />{ocupado && r ? `Guardando ${hechos} de ${buenas.length}` : buenas.length ? `Importar ${buenas.length}` : 'Importar'}</button></>}>
    <div className="fila envuelve"><label className="boton pri" style={{ cursor: 'pointer' }}><FileUp size={18} />{r ? 'Elegir otro archivo' : 'Elegir archivo de Excel'}<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden disabled={ocupado} onChange={(e) => { void elegir(e.target.files?.[0]); e.target.value = '' }} /></label>
      <button className="boton" onClick={() => correr(() => plantilla(clase))}><Download size={18} />Descargar plantilla</button></div>
    {!r ? <ul className="suave" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
      <li>{clase === 'productos' ? 'Los productos se reconocen por su código: si ya existe se actualiza, si no se crea.' : 'Los clientes se reconocen por identificación o por nombre: si ya existe se actualiza, si no se crea.'}</li>
      <li>Una celda vacía conserva el dato que ya tenía.</li>{clase === 'clientes' && <li>Las rutas que no existan se crean solas.</li>}<li>Antes de guardar verá un resumen con los errores.</li></ul>
      : <><p className="suave">{archivo}</p><div className="cifras" style={{ gridTemplateColumns: 'repeat(3,1fr)', margin: 0 }}>{([['Nuevos', nuevas], ['Se actualizan', buenas.length - nuevas], ['Con error', malas.length]] as const).map(([t, n]) => <div className="tarjeta cifra" key={t}><span className="suave">{t}</span><b>{n}</b></div>)}</div>
        {r.rutas.length > 0 && <div className="nota info">Se crearán las rutas: {r.rutas.map((x) => x.nombre).join(', ')}</div>}
        {r.ignoradas.length > 0 && <div className="nota">Columnas que no se usan: {r.ignoradas.join(', ')}</div>}
        {clase === 'productos' && buenas.some((f) => !f.nuevo && f.datos.existencia !== undefined) && <label className="fila"><input type="checkbox" checked={fijar} onChange={(e) => setFijar(e.target.checked)} /><span>También cambiar la existencia de los productos que ya existen<br /><small className="suave">Se registra como conteo físico. Hágalo cuando los vendedores no tengan ventas por enviar.</small></span></label>}
        {malas.length > 0 && <div><h2 style={{ marginBottom: 6 }}>Filas con error (no se importan)</h2><div className="lista">{malas.slice(0, 50).map((f) => <div key={f.n} style={{ padding: '8px 0', borderBottom: '1px solid var(--linea)' }}><b>Fila {f.n}</b> {f.nombre || f.clave}<br /><span className="chico" style={{ color: 'var(--rojo)' }}>{f.errores.join(' · ')}</span></div>)}</div>{malas.length > 50 && <p className="suave chico">y {malas.length - 50} más</p>}</div>}
        {buenas.length > 0 && <div><h2 style={{ marginBottom: 6 }}>Vista previa</h2>{buenas.slice(0, 8).map((f) => <div key={f.n} className="fila entre" style={{ padding: '8px 0', borderBottom: '1px solid var(--linea)' }}><span className="crece corta">{f.clave} {f.nombre}</span><span className={`placa ${f.nuevo ? 'verde' : 'azul'}`}>{f.nuevo ? 'Nuevo' : 'Se actualiza'}</span></div>)}</div>}</>}
  </Ventana>
}
