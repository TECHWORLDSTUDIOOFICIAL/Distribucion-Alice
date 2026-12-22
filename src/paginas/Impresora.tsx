import { useState } from 'react'
import { Printer } from 'lucide-react'
import { deModelo, docPrueba, esHoja, guardarImpresora, impresora, imprimir, MODELOS, type Impresora as Imp } from '../lib/imprimir'
import { avisar, Campo, Segmento, useConfig } from '../ui'

export default function Impresora() {
  const cfg = useConfig(); const [i, setI] = useState<Imp>(() => impresora(cfg))
  const cambiar = (p: Partial<Imp>) => setI((x) => ({ ...x, ...p }))
  const mm = (k: 'papel' | 'util' | 'izq', min: number, max: number) => ({ type: 'number', inputMode: 'decimal' as const, step: '0.5', min, max, value: i[k], onChange: (e: { target: { value: string } }) => cambiar({ [k]: Number(e.target.value) }) })
  const problema = !(i.papel >= 40 && i.papel <= 220) ? 'El papel debe medir entre 40 y 220 mm' : !(i.util >= 30) ? 'El ancho útil debe ser de 30 mm o más' : i.izq < 0 || i.izq + i.util > i.papel ? 'El margen más el ancho útil no caben en el papel' : ''
  return <><div className="cabeza"><div><h1>Impresora</h1><p className="suave">Se guarda solo en este equipo. Cada celular o computadora puede usar una distinta.</p></div></div>
    <div className="pila" style={{ maxWidth: 720 }}>
      <section className="tarjeta pila"><h2>Papel</h2>
        <Campo t="Ancho del rollo"><select className="ent" value={i.modelo} onChange={(e) => setI({ ...deModelo(e.target.value), letra: i.letra, logo: i.logo })}>{MODELOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
        {!esHoja(i) && <div className="rejilla2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}><Campo t="Papel (mm)" {...mm('papel', 40, 220)} /><Campo t="Ancho útil (mm)" {...mm('util', 30, 216)} /><Campo t="Margen izquierdo (mm)" {...mm('izq', 0, 40)} /></div>}
        <div className="campo">Tamaño de letra<Segmento nombre="Tamaño de letra" v={i.letra} set={(letra) => cambiar({ letra })} op={[['chica', 'Chica'], ['normal', 'Normal'], ['grande', 'Grande']]} /></div>
        <label className="fila"><input type="checkbox" checked={i.logo} onChange={(e) => cambiar({ logo: e.target.checked })} />Imprimir el logo</label>
        {problema && <div className="nota malo">{problema}</div>}
        <div className="fila envuelve"><button className="boton pri" disabled={!!problema} onClick={() => { guardarImpresora(i); avisar('Impresora guardada') }}>Guardar</button><button className="boton" disabled={!!problema} onClick={() => imprimir(docPrueba(i), cfg, i)}><Printer size={18} />Imprimir prueba</button></div></section>
      <section className="tarjeta pila"><h2>Si no sale bien</h2><ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>
        <li><b>Se corta a la derecha:</b> baje el ancho útil o el margen izquierdo de 1 en 1 mm.</li><li><b>Sobra espacio a los lados:</b> suba el ancho útil.</li>
        <li><b>Sale muy pequeño:</b> en la ventana de impresión elija el mismo papel de su impresora, escala 100% y márgenes "Ninguno".</li>
        <li><b>En Android:</b> la impresora Bluetooth necesita la aplicación de su fabricante o un servicio de impresión como RawBT, activado en Ajustes → Impresión.</li>
        <li><b>En computadora:</b> instale el controlador de la impresora y elija en él el ancho del rollo.</li></ul></section>
    </div></>
}
