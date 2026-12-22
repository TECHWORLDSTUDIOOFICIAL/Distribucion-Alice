import { useEffect, useState } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes, Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { House, ShoppingCart, FileText, HandCoins, Users, Package, Truck, ChartColumn, Settings, Menu, RefreshCw, CloudOff, CloudCheck, CloudUpload, LogOut, UserCog, Printer } from 'lucide-react'
import { abrir, db, olvidarPerfil, perfilGuardado, type Perfil } from './lib/db'
import { iniciarSync, sincronizar, useSync } from './lib/sync'
import { supabase } from './lib/supabase'
import { hora } from './lib/formato'
import { ENLACE_APK, Equipo, esNativo, versionNueva } from './lib/nativo'
import { Tostadas, Ventana, useConfig } from './ui'
import Entrar from './paginas/Entrar'
import Inicio from './paginas/Inicio'
import Vender from './paginas/Vender'
import Ventas from './paginas/Ventas'
import Cobros from './paginas/Cobros'
import Clientes from './paginas/Clientes'
import Inventario from './paginas/Inventario'
import Carga from './paginas/Carga'
import Reportes from './paginas/Reportes'
import { Ajustes, Usuarios } from './paginas/Administrar'
import Pendientes from './paginas/Pendientes'
import Impresora from './paginas/Impresora'

const guardado = perfilGuardado()
if (guardado) abrir(guardado)

export default function App() {
  const [perfil, setPerfil] = useState<Perfil | null>(guardado)
  return <>
    {esNativo ? <AvisoApk /> : <AvisoWeb />}
    {perfil ? <Marco key={perfil.id} /> : <Entrar listo={(p) => { abrir(p); setPerfil(p) }} />}
    <Tostadas />
  </>
}

function AvisoWeb() {
  const { needRefresh: [nueva], updateServiceWorker } = useRegisterSW()
  return nueva ? <div className="aviso">Hay una versión nueva del sistema.<button className="boton" onClick={() => updateServiceWorker(true)}>Actualizar</button></div> : null
}
function AvisoApk() {
  const [v, setV] = useState<string | null>(null)
  useEffect(() => { const f = () => void versionNueva().then(setV); f(); addEventListener('alice:volver', f); return () => removeEventListener('alice:volver', f) }, [])
  return v ? <div className="aviso">Hay una versión nueva ({v}). Se instala encima, sin borrar datos.<a className="boton" href={ENLACE_APK} target="_blank" rel="noreferrer">Descargar</a></div> : null
}

function Marco() {
  useEffect(iniciarSync, [])
  useEffect(() => { if (esNativo) void Equipo.permitirAvisos().catch(() => {}) }, [])
  useConfig()
  const s = useSync()
  const perfil = perfilGuardado()! // se refresca con cada sincronización
  const admin = perfil.rol === 'admin'
  const [menu, setMenu] = useState(false)
  const [saliendo, setSaliendo] = useState(false)
  const cola = useLiveQuery(() => db.cola.toArray(), [], [])
  const porAprobar = useLiveQuery(() => db.ventas.filter((v) => v.tipo === 'pedido' && v.estado === 'pendiente').count(), [], 0)
  const conError = cola.filter((c) => c.error).length
  const horas = cola.reduce((m, c) => Math.max(m, typeof c.datos.fecha === 'string' ? (Date.now() - Date.parse(c.datos.fecha)) / 36e5 : 0), 0)

  const cerrar = async () => {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
    // Sin internet signOut no borra la sesión guardada; y recargar corta cualquier envío que siga en curso.
    Object.keys(localStorage).filter((k) => k.startsWith('sb-')).forEach((k) => localStorage.removeItem(k))
    olvidarPerfil(); location.hash = ''; location.reload()
  }
  const paginas = [
    { a: '/', t: 'Inicio', i: House }, { a: '/vender', t: 'Vender', i: ShoppingCart },
    { a: '/ventas', t: 'Ventas', i: FileText, n: admin ? porAprobar : 0 }, { a: '/cobros', t: 'Cobros', i: HandCoins },
    { a: '/clientes', t: 'Clientes', i: Users }, { a: '/inventario', t: 'Inventario', i: Package },
    ...(admin ? [{ a: '/carga', t: 'Carga de ruta', i: Truck }] : []),
    { a: '/reportes', t: admin ? 'Reportes' : 'Cierre y reportes', i: ChartColumn }, { a: '/impresora', t: 'Impresora', i: Printer },
    ...(admin ? [{ a: '/usuarios', t: 'Usuarios', i: UserCog }, { a: '/ajustes', t: 'Ajustes', i: Settings }] : []),
  ]
  const enlace = (p: (typeof paginas)[number]) => (
    <NavLink key={p.a} to={p.a} end={p.a === '/'} className="nav" title={p.t} onClick={() => setMenu(false)}><p.i size={20} /><span>{p.t}</span>{!!p.n && <span className="globo">{p.n}</span>}</NavLink>
  )
  if (s.aviso === 'bloqueado') return (
    <div className="entrada"><div className="tarjeta"><img src="./logo.png" alt="Distribución Alice" /><p>Su usuario está desactivado. Hable con el administrador.</p>
      <button className="boton" onClick={() => void sincronizar()}>Volver a intentar</button><button className="boton" onClick={cerrar}>Cerrar sesión</button></div></div>
  )
  return (
    <HashRouter>
      <div className="marco">
        <nav className="lateral" aria-label="Principal"><img src="./logo.png" alt="Distribución Alice" />{paginas.map(enlace)}
          <span className="crece" /><button className="nav" title="Cerrar sesión" aria-label="Cerrar sesión" onClick={() => setSaliendo(true)}><LogOut size={20} /><span>Cerrar sesión</span></button></nav>
        <div style={{ minWidth: 0 }}>
          <header className="barra">
            <img src="./logo.png" alt="Distribución Alice" />
            <span className="crece" />
            <Link to="/pendientes" className={`placa ${conError ? 'rojo' : !s.conexion || cola.length ? 'ambar' : 'verde'}`} style={{ textDecoration: 'none', padding: '7px 12px' }}>
              {!s.conexion ? <CloudOff size={16} /> : cola.length ? <CloudUpload size={16} /> : <CloudCheck size={16} />}
              {conError ? `${conError} con error` : !s.conexion ? `Sin internet${cola.length ? ` · ${cola.length} por enviar` : ''}` : cola.length ? `${cola.length} por enviar` : s.ultimo ? `Al día ${hora(new Date(s.ultimo).toISOString())}` : 'Conectando'}
            </Link>
            <button className="icono" onClick={() => void sincronizar()} aria-label="Sincronizar ahora" title="Sincronizar ahora" disabled={s.trabajando}><RefreshCw size={18} /></button>
            <div className="chico der corta quien" style={{ maxWidth: 130 }}><div className="fuerte corta">{perfil.nombre}</div><div className="suave">{admin ? 'Administrador' : 'Vendedor'}</div></div>
          </header>
          {s.aviso === 'sesion' && <div className="aviso">Su sesión venció. Puede seguir vendiendo, pero debe entrar de nuevo para enviar los datos.<button className="boton" onClick={() => setSaliendo(true)}>Entrar de nuevo</button></div>}
          {horas >= 4 && !conError && s.aviso !== 'sesion' && <div className="aviso">Lleva {Math.floor(horas)} horas con ventas sin enviar. Busque señal o guarde un respaldo.<Link className="boton" to="/pendientes">Ver pendientes</Link></div>}
          {s.aviso === 'error' && <div className="aviso malo">No se pudo actualizar la información: {s.detalle}</div>}
          <main className="contenido">
            <Routes>
              <Route path="/" element={<Inicio />} /><Route path="/vender" element={<Vender />} /><Route path="/ventas" element={<Ventas />} />
              <Route path="/cobros" element={<Cobros />} /><Route path="/clientes" element={<Clientes />} /><Route path="/inventario" element={<Inventario />} />
              <Route path="/reportes" element={<Reportes />} /><Route path="/pendientes" element={<Pendientes />} /><Route path="/impresora" element={<Impresora />} />
              {admin && <><Route path="/carga" element={<Carga />} /><Route path="/usuarios" element={<Usuarios />} /><Route path="/ajustes" element={<Ajustes />} /></>}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
        <nav className="inferior" aria-label="Accesos rápidos">{paginas.slice(0, 4).map(enlace)}<button className="nav" onClick={() => setMenu(true)}><Menu size={20} /><span>Más</span></button></nav>
      </div>
      {menu && <Ventana titulo="Menú" cerrar={() => setMenu(false)}><div>{paginas.slice(4).map(enlace)}<button className="nav" onClick={() => { setMenu(false); setSaliendo(true) }}><LogOut size={20} />Cerrar sesión</button></div></Ventana>}
      {saliendo && <Ventana titulo="Cerrar sesión" cerrar={() => setSaliendo(false)} pie={<><button className="boton" onClick={() => setSaliendo(false)}>Cancelar</button><button className="boton pri" onClick={cerrar}>Cerrar sesión</button></>}>
        {cola.length > 0 && <p className="nota">Hay {cola.length} documentos sin enviar. Quedan guardados en este equipo y se enviarán cuando vuelva a entrar con este mismo usuario.</p>}
        <p>Para volver a entrar necesitará internet.</p></Ventana>}
    </HashRouter>
  )
}
