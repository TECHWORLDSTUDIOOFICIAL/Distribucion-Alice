import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type InputHTMLAttributes } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Search, X, CloudOff, CircleAlert, Clock, CheckCheck, Ban, FileCheck } from 'lucide-react'
import { db, type Config, type Venta, type Envio } from './lib/db'
import { CONFIG_BASE, usarMoneda } from './lib/formato'

export function useConfig(): Config {
  const c = useLiveQuery(() => db.kv.get('config'))
  const cfg = (c?.v as Config | undefined) ?? CONFIG_BASE
  usarMoneda(cfg.moneda)
  return cfg
}

// ---------- Mensajes ----------
let msgs: { id: number; texto: string; malo: boolean }[] = []
const oy = new Set<() => void>()
const setMsgs = (m: typeof msgs) => { msgs = m; oy.forEach((f) => f()) }
let nm = 0
export function avisar(texto: string, malo = false) {
  const id = ++nm; setMsgs([...msgs.slice(-2), { id, texto, malo }])
  setTimeout(() => setMsgs(msgs.filter((m) => m.id !== id)), malo ? 6000 : 3000)
}
export function Tostadas() {
  const m = useSyncExternalStore((f) => { oy.add(f); return () => oy.delete(f) }, () => msgs)
  return <div className="tostadas" role="status" aria-live="polite">{m.map((x) => <div key={x.id} className={`tostada ${x.malo ? 'malo' : ''}`}>{x.texto}</div>)}</div>
}

/** Ejecuta una acción mostrando errores y evitando el doble toque. */
export function useAccion() {
  const [ocupado, setOcupado] = useState(false)
  const ref = useRef(false)
  const correr = async (f: () => Promise<unknown>, ok?: string) => {
    if (ref.current) return
    ref.current = true; setOcupado(true)
    try { await f(); if (ok) avisar(ok) } catch (e) { avisar((e as Error).message, true) } finally { ref.current = false; setOcupado(false) }
  }
  return [ocupado, correr] as const
}

export function Ventana({ titulo, cerrar, children, pie, ancha }: { titulo: string; cerrar: () => void; children: ReactNode; pie?: ReactNode; ancha?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const fn = useRef(cerrar); fn.current = cerrar
  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus()
    const t = (e: KeyboardEvent) => {
      const v = document.querySelectorAll('.ventana')
      if (e.key === 'Escape' && v[v.length - 1] === ref.current) fn.current()
    }
    addEventListener('keydown', t)
    return () => { removeEventListener('keydown', t); previo?.focus?.() }
  }, [])
  return (
    <div className="velo" onMouseDown={(e) => e.target === e.currentTarget && cerrar()}>
      <div className={`ventana ${ancha ? 'ancha' : ''}`} role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1} ref={ref}>
        <header><h2>{titulo}</h2><button className="icono" onClick={cerrar} aria-label="Cerrar"><X size={20} /></button></header>
        <div className="cuerpo">{children}</div>
        {pie && <footer>{pie}</footer>}
      </div>
    </div>
  )
}

export function Campo({ t, ayuda, children, ...p }: { t: string; ayuda?: string; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="campo">{t}{children ?? <input className="ent" {...p} />}{ayuda && <small>{ayuda}</small>}</label>
}
export function Segmento<T extends string>({ v, set, op, nombre }: { v: T; set: (x: T) => void; op: readonly (readonly [T, string])[]; nombre: string }) {
  return <div className="segm" role="group" aria-label={nombre}>{op.map(([k, t]) => <button type="button" key={k} aria-pressed={v === k} onClick={() => set(k)}>{t}</button>)}</div>
}
export function Buscar({ q, set, t }: { q: string; set: (s: string) => void; t: string }) {
  return <div className="busca"><Search size={18} /><input className="ent" type="search" placeholder={t} aria-label={t} value={q} onChange={(e) => set(e.target.value)} /></div>
}
export function Vacio({ children }: { children: ReactNode }) { return <div className="vacio">{children}</div> }

export interface Col<T> { t: string; v: (x: T) => ReactNode; der?: boolean; acc?: boolean }
export function Tabla<T>({ cols, filas, clave, abrir, vacio }: { cols: Col<T>[]; filas: T[]; clave: (x: T) => string; abrir?: (x: T) => void; vacio: ReactNode }) {
  const [max, setMax] = useState(60)
  if (!filas.length) return <div className="tarjeta"><Vacio>{vacio}</Vacio></div>
  return (
    <div className="tarjeta envoltura">
      <table className={`tabla ${cols.length <= 3 ? 'pocas' : cols.length <= 5 ? 'medias' : 'muchas'}`}>
        <thead><tr>{cols.map((c) => <th key={c.t} className={c.der ? 'der' : ''}>{c.t}</th>)}</tr></thead>
        <tbody>{filas.slice(0, max).map((f) => (
          <tr key={clave(f)} className={abrir ? 'clic' : ''} tabIndex={abrir ? 0 : undefined} onClick={abrir && (() => abrir(f))}
            onKeyDown={abrir && ((e) => { if (e.key === 'Enter' && e.target === e.currentTarget) abrir(f) })}>
            {cols.map((c) => <td key={c.t} data-t={c.t} className={`${c.der ? 'der num' : ''} ${c.acc ? 'acc' : ''}`}>{c.v(f)}</td>)}
          </tr>))}</tbody>
      </table>
      {filas.length > max && <div style={{ padding: 14, textAlign: 'center' }}><button className="boton" onClick={() => setMax(max + 100)}>Mostrar más ({filas.length - max})</button></div>}
    </div>
  )
}

export function PlacaEnvio({ e }: { e?: Envio }) {
  if (!e) return null
  return e === 'error' ? <span className="placa rojo"><CircleAlert size={13} />No enviada</span> : <span className="placa ambar"><CloudOff size={13} />Por enviar</span>
}
export function PlacaEstado({ v }: { v: Venta }) {
  if (v.estado === 'anulado') return <span className="placa rojo"><Ban size={13} />Anulado</span>
  if (v.tipo === 'pedido') return v.estado === 'pendiente' ? <span className="placa ambar"><Clock size={13} />Por aprobar</span>
    : v.estado === 'aprobado' ? <span className="placa azul"><CheckCheck size={13} />Aprobado</span> : <span className="placa verde"><FileCheck size={13} />Facturado</span>
  if (v.condicion === 'contado') return <span className="placa verde"><CheckCheck size={13} />Contado</span>
  if (v.saldo <= 0) return <span className="placa verde"><CheckCheck size={13} />Crédito pagado</span>
  return vencida(v) ? <span className="placa rojo"><CircleAlert size={13} />Vencida</span> : <span className="placa azul"><Clock size={13} />Crédito</span>
}
export const vencida = (v: Venta) => {
  const h = new Date(); const s = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`
  return v.saldo > 0 && !!v.vence && v.vence < s
}

export function Barras({ datos, valor }: { datos: { clave: string; corto: string; largo: string; n: number }[]; valor: (n: number) => string }) {
  const max = Math.max(...datos.map((d) => d.n), 1)
  const cada = Math.ceil(datos.length / 7)
  return <>
    <div className="barras">{datos.map((d) => (
      <button type="button" className="col" key={d.clave} aria-label={`${d.largo}: ${valor(d.n)}`}>
        <i style={{ height: `${d.n > 0 ? Math.max((d.n / max) * 100, 1.5) : 0}%` }} /><span className="rot">{d.largo}<br /><b>{valor(d.n)}</b></span>
      </button>))}</div>
    <div className="ejes" aria-hidden>{datos.map((d, i) => <span key={d.clave}>{(datos.length - 1 - i) % cada === 0 ? d.corto : ''}</span>)}</div>
  </>
}
