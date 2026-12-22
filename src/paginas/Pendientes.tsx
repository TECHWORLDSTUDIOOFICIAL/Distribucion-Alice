import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CloudCheck, RefreshCw } from 'lucide-react'
import { db, type EnCola, type Pago, type Venta } from '../lib/db'
import { sincronizar, useSync } from '../lib/sync'
import { r2 } from '../lib/formato'
import { useAccion, Vacio, Ventana } from '../ui'

export default function Pendientes() {
  const s = useSync(); const cola = useLiveQuery(() => db.cola.toArray(), []); const [quita, setQuita] = useState<EnCola | null>(null); const [ocupado, correr] = useAccion()
  if (!cola) return null
  const descartar = (e: EnCola) => correr(async () => {
    await db.transaction('rw', db.cola, db.ventas, db.pagos, async () => {
      // Pudo enviarse mientras la ventana estaba abierta: en ese caso ya no se descarta.
      if (!(await db.cola.get(e.n!))?.error) throw new Error('Este documento ya se envió')
      await db.cola.delete(e.n!)
      if (e.tipo === 'venta') { const v = e.datos as unknown as Venta; await db.ventas.delete(v.id); if (v.pedido_id) await db.ventas.update(v.pedido_id, { estado: 'aprobado' }) }
      if (e.tipo === 'pago') { const p = e.datos as unknown as Pago; await db.pagos.delete(p.id); const v = await db.ventas.get(p.venta_id); if (v && v.estado === 'emitida') await db.ventas.update(v.id, { saldo: r2(v.saldo + p.monto) }) }
    })
    setQuita(null); await sincronizar()
  }, 'Documento descartado')
  return <><div className="cabeza"><div><h1>Sincronización</h1><p className="suave">{s.conexion ? 'Conectado' : 'Sin internet. Puede seguir vendiendo.'}</p></div><button className="boton pri" disabled={s.trabajando} onClick={() => void sincronizar()}><RefreshCw size={18} />{s.trabajando ? 'Enviando…' : 'Sincronizar ahora'}</button></div>
    <section className="tarjeta">{cola.length ? <div>{cola.map((e) => <div key={e.n} className="fila entre envuelve" style={{ padding: '12px 0', borderBottom: '1px solid var(--linea)' }}><span className="crece"><span className="fuerte">{e.titulo}</span><br /><span className="chico" style={{ color: e.error ? 'var(--rojo)' : 'var(--tinta2)' }}>{e.error ? `No se pudo enviar: ${e.error}` : 'Se enviará al volver la señal'}</span></span>{e.error && <button className="boton rojo" onClick={() => setQuita(e)}>Descartar</button>}</div>)}</div>
      : <Vacio><CloudCheck size={30} color="var(--verde)" />Todo está enviado. No hay nada pendiente en este equipo.</Vacio>}</section>
    {quita && <Ventana titulo="Descartar documento" cerrar={() => setQuita(null)} pie={<><button className="boton" onClick={() => setQuita(null)}>Volver</button><button className="boton rojo" disabled={ocupado} onClick={() => descartar(quita)}>Descartar</button></>}><p><b>{quita.titulo}</b> se borrará de este equipo y nunca llegará al administrador. Si ya entregó producto o recibió dinero, hable antes con el administrador.</p></Ventana>}</>
}
