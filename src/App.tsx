import { useEffect, useState } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes, Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { House, ShoppingCart, FileText, HandCoins, Users, Package, Truck, ChartColumn, Settings, Menu, RefreshCw, CloudOff, CloudCheck, CloudUpload, UsersRound, UserCog, Printer } from 'lucide-react'
import { abrir, activo, db, perfilGuardado, puede, veTodo } from './lib/db'
import { bloquear, equipo, vigilarInactividad } from './lib/acceso'
import { iniciarSync, sincronizar, useSync } from './lib/sync'
import { hora } from './lib/formato'
import { ENLACE_APK, Equipo, esNativo, versionNueva } from './lib/nativo'
import { Tostadas, Ventana, useConfig } from './ui'
import { AbrirEquipo, PanelUsuarios } from './paginas/Acceso'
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

// Quien ya usaba el sistema con el acceso anterior puede seguir vendiendo hasta que se autorice el equipo.
const guardado = activo || !equipo() ? perfilGuardado() : null
if (guardado) abrir(guardado)

export default function App() {
  const [autorizar, setAutorizar] = useState(false)
  return <>
    {esNativo ? <AvisoApk /> : <AvisoWeb />}
    {guardado && !autorizar ? <Marco autorizar={() => setAutorizar(true)} /> : equipo() ? <PanelUsuarios /> : <AbrirEquipo volver={guardado ? () => setAutorizar(false) : undefined} />}
    <Tostadas />
  </>
}

function AvisoWeb() {
  const { needRefresh: [nueva], updateServiceWorker } = useRegisterSW()
  return nueva ? <div className="aviso">Hay una versión nueva del sistema.<button className="boton" onClick={() => { void updateServiceWorker(true); setTimeout(() => location.reload(), 3000) }}>Actualizar</button></div> : null
}
function AvisoApk() {
  const [v, setV] = useState<string | null>(null)
  useEffect(() => { const f = () => void versionNueva().then(setV); f(); addEventListener('alice:volver', f); return () => removeEventListener('alice:volver', f) }, [])
  return v ? <div className="aviso">Hay una versión nueva ({v}). Se instala encima, sin borrar datos.<a className="boton" href={ENLACE_APK} target="_blank" rel="noreferrer">Descargar</a></div> : null
}

function Marco({ autorizar }: { autorizar: () => void }) {
  useEffect(iniciarSync, [])
  useEffect(() => (activo ? vigilarInactividad() : undefined), [])
  useEffect(() => { if (esNativo) void Equipo.permitirAvisos().catch(() => {}) }, [])
  useConfig()
  const s = useSync()
  const perfil = perfilGuardado()! // se refresca con cada sincronización
  const admin = perfil.rol === 'admin'
  const [menu, setMenu] = useState(false)
  const cola = useLiveQuery(() => db.cola.toArray(), [], [])
  const porAprobar = useLiveQuery(() => db.ventas.filter((v) => v.tipo === 'pedido' && v.estado === 'pendiente').count(), [], 0)
  const conError = cola.filter((c) => c.error).length
  const horas = cola.reduce((m, c) => Math.max(m, typeof c.datos.fecha === 'string' ? (Date.now() - Date.parse(c.datos.fecha)) / 36e5 : 0), 0)

  const cambiar = activo ? bloquear : autorizar
  const vende = puede('facturar', perfil) || puede('preventa', perfil)
  const paginas: { a: string; t: string; i: typeof House; n?: number }[] = [
    { a: '/', t: 'Inicio', i: House }, ...(vende ? [{ a: '/vender', t: 'Vender', i: ShoppingCart }] : []),
    { a: '/ventas', t: 'Ventas', i: FileText, n: puede('aprobar', perfil) ? porAprobar : 0 }, { a: '/cobros', t: 'Cobros', i: HandCoins },
    { a: '/clientes', t: 'Clientes', i: Users }, { a: '/inventario', t: 'Inventario', i: Package },
    ...(puede('aprobar', perfil) ? [{ a: '/carga', t: 'Carga de ruta', i: Truck }] : []),
    { a: '/reportes', t: veTodo(perfil) ? 'Reportes' : 'Cierre y reportes', i: ChartColumn }, { a: '/impresora', t: 'Impresora', i: Printer },
    ...(admin ? [{ a: '/usuarios', t: 'Usuarios', i: UserCog }, { a: '/ajustes', t: 'Ajustes', i: Settings }] : []),
  ]
  const enlace = (p: (typeof paginas)[number]) => (
    <NavLink key={p.a} to={p.a} end={p.a === '/'} className="nav" title={p.t} onClick={() => setMenu(false)}><p.i size={20} /><span>{p.t}</span>{!!p.n && <span className="globo">{p.n}</span>}</NavLink>
  )
  if (s.aviso === 'bloqueado') return (
    <div className="entrada"><div className="tarjeta"><img src="./logo.png" alt="Distribución Alice" /><p>Su usuario está desactivado. Hable con el administrador.</p>
      <button className="boton" onClick={() => void sincronizar()}>Volver a intentar</button><button className="boton" onClick={cambiar}>Cambiar usuario</button></div></div>
  )
  return (
    <HashRouter>
      <div className="marco">
        <nav className="lateral" aria-label="Principal"><img src="./logo.png" alt="Distribución Alice" />{paginas.map(enlace)}
          <span className="crece" /><button className="nav" title="Cambiar usuario" aria-label="Cambiar usuario" onClick={cambiar}><UsersRound size={20} /><span>Cambiar usuario</span></button></nav>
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
          {s.aviso === 'sesion' && <div className="aviso">Su sesión venció. Puede seguir vendiendo, pero debe poner su código de nuevo, con internet, para enviar los datos.<button className="boton" onClick={cambiar}>Entrar de nuevo</button></div>}
          {!activo && <div className="aviso">Ahora cada persona entra con su código. Para activarlo aquí se necesitan el correo y la contraseña del administrador.<button className="boton" onClick={autorizar}>Activar</button></div>}
          {horas >= 4 && !conError && s.aviso !== 'sesion' && <div className="aviso">Lleva {Math.floor(horas)} horas con ventas sin enviar. Busque señal o guarde un respaldo.<Link className="boton" to="/pendientes">Ver pendientes</Link></div>}
          {s.aviso === 'error' && <div className="aviso malo">No se pudo actualizar la información: {s.detalle}</div>}
          <main className="contenido">
            <Routes>
              <Route path="/" element={<Inicio />} /><Route path="/vender" element={vende ? <Vender /> : <Navigate to="/" replace />} /><Route path="/ventas" element={<Ventas />} />
              <Route path="/cobros" element={<Cobros />} /><Route path="/clientes" element={<Clientes />} /><Route path="/inventario" element={<Inventario />} />
              <Route path="/reportes" element={<Reportes />} /><Route path="/pendientes" element={<Pendientes />} /><Route path="/impresora" element={<Impresora />} />
              {puede('aprobar', perfil) && <Route path="/carga" element={<Carga />} />}
              {admin && <><Route path="/usuarios" element={<Usuarios />} /><Route path="/ajustes" element={<Ajustes />} /></>}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
        <nav className="inferior" aria-label="Accesos rápidos">{paginas.slice(0, 4).map(enlace)}<button className="nav" onClick={() => setMenu(true)}><Menu size={20} /><span>Más</span></button></nav>
      </div>
      {menu && <Ventana titulo="Menú" cerrar={() => setMenu(false)}><div>{paginas.slice(4).map(enlace)}<button className="nav" onClick={() => { cambiar() }}><UsersRound size={20} />Cambiar usuario</button></div></Ventana>}
    </HashRouter>
  )
}
