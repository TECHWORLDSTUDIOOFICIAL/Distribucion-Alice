import type { Config, Pago, Venta, Cliente } from './db'
import { aBase64, Equipo, esNativo, type Bluetooth } from './nativo'
import { aEscpos, ticketEnPuntos } from './escpos'
import { avisar } from '../ui'
import { cant, dinero, fecha, hora, num, METODOS, r2 } from './formato'

const e = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---------- Impresora de ESTE equipo ----------
export interface Impresora { modelo: string; papel: number; util: number; izq: number; letra: 'chica' | 'normal' | 'grande'; logo: boolean; bt?: Bluetooth }
/** [clave, nombre, ancho del rollo en mm, ancho útil en mm]. El cabezal siempre imprime menos que el rollo. */
export const MODELOS: readonly (readonly [string, string, number, number])[] = [
  ['58', '57 / 58 mm (portátil Bluetooth)', 58, 48], ['70', '69.5 / 70 mm', 70, 57], ['76', '75 / 76 mm (matricial)', 76, 63], ['80', '79.5 / 80 mm (la más común)', 80, 72],
  ['84', '82.5 / 83 / 84 mm', 84, 72], ['112', '110 / 112 mm', 112, 104], ['carta', 'Hoja carta', 216, 190], ['a4', 'Hoja A4', 210, 185], ['otra', 'Otra medida', 80, 72],
]
export const deModelo = (m: string): Impresora => { const x = MODELOS.find((y) => y[0] === m) ?? MODELOS[3]; return { modelo: x[0], papel: x[2], util: x[3], izq: r2((x[2] - x[3]) / 2), letra: 'normal', logo: true } }
const CLAVE = 'alice.impresora'
export function impresora(cfg: Config): Impresora {
  try { const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null'); if (g?.util > 0) return { ...deModelo(g.modelo), ...g } } catch { /* se usa la general */ }
  return deModelo(cfg.papel)
}
export const guardarImpresora = (i: Impresora) => localStorage.setItem(CLAVE, JSON.stringify(i))
export const esHoja = (i: Impresora) => i.modelo === 'carta' || i.modelo === 'a4'

/** Imprime con la medida de este equipo. El alto del ticket se mide para no gastar papel de más. */
export function imprimir(html: string, cfg: Config, imp = impresora(cfg)) {
  const caja = document.getElementById('impresion')!
  const hoja = esHoja(imp)
  const letra = (hoja ? 12 : imp.util <= 50 ? 10.5 : imp.util <= 60 ? 11 : imp.util <= 80 ? 12 : 14) * { chica: 0.88, normal: 1, grande: 1.18 }[imp.letra]
  const estilos = `
    .doc{box-sizing:border-box;width:${imp.util}mm;margin-left:${imp.izq}mm;font:${letra}px/1.35 Arial,Helvetica,sans-serif;color:#000;overflow-wrap:anywhere;padding:${hoja ? '12mm 0' : '2mm 0 6mm'}}
    .doc h1{font-size:1.3em;margin:0;letter-spacing:0}.doc .c{text-align:center}.doc img{width:${hoja ? '55mm' : '75%'};${hoja ? '' : 'filter:grayscale(1) contrast(1.6)'}}
    .doc table{width:100%;border-collapse:collapse;margin:2mm 0}.doc td,.doc th{padding:.6mm 0;vertical-align:top;text-align:left;font-size:1em}
    .doc .d{text-align:right;white-space:nowrap;overflow-wrap:normal;padding-left:2mm}.doc hr{border:0;border-top:1px dashed #000;margin:2mm 0}.doc tr{break-inside:avoid}
    .doc .t td{font-size:1.25em;font-weight:700}.doc .x{border:2px solid #000;text-align:center;font-weight:700;padding:1mm;margin:2mm 0}
    .doc .firma{margin-top:12mm;border-top:1px solid #000;text-align:center;padding-top:1mm}
  `
  caja.innerHTML = `<style>${estilos}</style><div class="doc">${html}</div>`
  if (!imp.logo) caja.querySelectorAll('img').forEach((x) => x.remove())
  // Medición fuera de pantalla; después vuelve a quedar oculto salvo al imprimir.
  caja.style.cssText = 'display:block;position:absolute;left:-9999px;top:0'
  const lanzar = () => {
    const doc = caja.querySelector<HTMLElement>('.doc')!
    if (esNativo && imp.bt && !hoja) {
      const bt = imp.bt
      avisar(`Imprimiendo en ${bt.nombre}…`)
      // El cabezal ya empieza en el borde útil, por eso aquí no lleva margen.
      doc.style.marginLeft = '0'
      void ticketEnPuntos(doc, estilos, imp.util).then((t) => Equipo.imprimirBluetooth({ mac: bt.mac, datos: aBase64(aEscpos(t, imp.papel >= 76)) }))
        .catch((x: Error) => avisar(x.message || 'No se pudo imprimir', true)).finally(() => { caja.style.cssText = '' })
      return
    }
    const mm = Math.ceil(doc.offsetHeight * 0.26459) + 4
    caja.style.cssText = ''
    // La medida se reemplaza en la próxima impresión y no al terminar: Android avisa "terminado" antes de dibujar la página.
    let st = document.getElementById('medida')
    if (!st) { st = document.createElement('style'); st.id = 'medida'; document.head.append(st) }
    st.textContent = `@page{size:${hoja ? (imp.modelo === 'a4' ? 'A4' : 'letter') : `${imp.papel}mm ${Math.max(mm, 50)}mm`};margin:0}`
    if (esNativo) void Equipo.imprimirSistema({ nombre: 'Distribucion Alice', ancho: imp.papel, alto: hoja ? (imp.modelo === 'a4' ? 297 : 279) : Math.max(mm, 50) }).catch((x: Error) => avisar(x.message, true))
    else window.print()
  }
  const img = caja.querySelector('img')
  if (img && !img.complete) { img.onload = lanzar; img.onerror = () => { img.remove(); lanzar() } } else lanzar()
}

/** Regla y muestra para ajustar el ancho y el margen de cualquier impresora. */
export const docPrueba = (i: Impresora) => `<div class="c"><img src="./logo.png" alt=""><h1>PÁGINA DE PRUEBA</h1>Papel ${cant(i.papel)} mm · útil ${cant(i.util)} mm · margen ${cant(i.izq)} mm</div>
  <div style="border:1px solid #000;height:7mm;margin:2mm 0;display:flex">${Array.from({ length: Math.floor(i.util / 10) }, (_, n) => `<span style="box-sizing:border-box;width:10mm;border-right:1px solid #000;text-align:right;padding-right:.5mm;font-size:.8em">${n + 1}</span>`).join('')}</div>
  <div>Deben verse completos los dos bordes del recuadro. Cada marca mide 1 cm.</div><hr><table><tr><td colspan="2">Arroz 5 lb áéíóúñ ¿¡</td></tr><tr><td>&nbsp;12 Unidad × 1,125.00</td><td class="d">13,500.00</td></tr><tr class="t"><td>TOTAL</td><td class="d">${e(dinero(13500))}</td></tr></table>`

const encabezado = (c: Config) => `<div class="c"><img src="./logo.png" alt=""><br>${c.empresa !== 'Distribución Alice' ? `<b>${e(c.empresa)}</b><br>` : ''}
  ${[c.identificacion, c.direccion, c.telefono && `Tel. ${c.telefono}`, c.correo].filter(Boolean).map(e).join('<br>')}</div><hr>`

export function docVenta(v: Venta, c: Config, vendedor: string, cliente?: Cliente) {
  const pedido = v.tipo === 'pedido'
  return `${encabezado(c)}<div class="c"><h1>${pedido ? 'PEDIDO' : 'FACTURA'} ${e(v.numero)}</h1></div>
  ${v.estado === 'anulado' ? '<div class="x">ANULADO</div>' : ''}
  <div>Fecha: ${fecha(v.fecha)} ${hora(v.fecha)}<br>Cliente: <b>${e(v.cliente_nombre)}</b>${cliente?.identificacion ? `<br>ID: ${e(cliente.identificacion)}` : ''}${cliente?.direccion ? `<br>${e(cliente.direccion)}` : ''}
  <br>Vendedor: ${e(vendedor)}<br>Condición: <b>${v.condicion === 'credito' ? 'CRÉDITO' : 'CONTADO'}</b>${v.condicion === 'credito' && v.vence ? ` · Vence ${fecha(v.vence)}` : v.condicion === 'contado' ? ` · ${METODOS[v.metodo]}` : ''}</div>
  <hr><table>${v.items.map((i) => `<tr><td colspan="2">${e(i.descripcion)}</td></tr><tr><td>&nbsp;${cant(i.cantidad)} ${e(i.unidad)} × ${num(i.precio)}</td><td class="d">${num(i.total)}</td></tr>`).join('')}</table><hr>
  <table><tr><td>Subtotal</td><td class="d">${num(v.subtotal)}</td></tr>${v.descuento ? `<tr><td>Descuento ${cant(v.descuento_pct)}%</td><td class="d">-${num(v.descuento)}</td></tr>` : ''}
  ${v.impuesto ? `<tr><td>${e(c.impuesto_nombre)} ${cant(v.impuesto_pct)}%</td><td class="d">${num(v.impuesto)}</td></tr>` : ''}<tr class="t"><td>TOTAL</td><td class="d">${e(dinero(v.total))}</td></tr></table>
  ${v.notas ? `<div>Nota: ${e(v.notas)}</div>` : ''}${pedido ? '<div class="c">Este documento no es una factura</div>' : ''}
  ${!pedido && v.condicion === 'credito' ? '<div class="firma">Recibí conforme</div>' : ''}<p class="c">${e(c.pie)}</p>`
}
export function docRecibo(p: Pago, v: Venta | undefined, c: Config, nombre: string, saldo: number | null) {
  return `${encabezado(c)}<div class="c"><h1>RECIBO ${e(p.numero)}</h1></div>${p.anulado ? '<div class="x">ANULADO</div>' : ''}
  <div>Fecha: ${fecha(p.fecha)} ${hora(p.fecha)}<br>Cliente: <b>${e(v?.cliente_nombre)}</b><br>Abono a factura: ${e(v?.numero)}<br>Forma de pago: ${METODOS[p.metodo]}<br>Recibió: ${e(nombre)}</div>
  <hr><table><tr class="t"><td>ABONO</td><td class="d">${e(dinero(p.monto))}</td></tr>${saldo !== null ? `<tr><td>Saldo de la factura</td><td class="d">${num(saldo)}</td></tr>` : ''}</table>
  ${p.nota ? `<div>Nota: ${e(p.nota)}</div>` : ''}<p class="c">${e(c.pie)}</p>`
}
export function docTabla(c: Config, titulo: string, sub: string, cols: string[], filas: (string | number)[][], pie = '') {
  return `${encabezado(c)}<div class="c"><h1>${e(titulo)}</h1>${e(sub)}</div><table><tr>${cols.map((x, i) => `<th class="${i ? 'd' : ''}">${e(x)}</th>`).join('')}</tr>
  ${filas.map((f) => `<tr>${f.map((x, i) => `<td class="${i ? 'd' : ''}">${e(x)}</td>`).join('')}</tr>`).join('')}</table><hr><b>${e(pie)}</b>`
}

export function whatsapp(v: Venta, c: Config, telefono = '') {
  const l = [`*${c.empresa}*`, `${v.tipo === 'pedido' ? 'Pedido' : 'Factura'} *${v.numero}* · ${fecha(v.fecha)}`, `Cliente: ${v.cliente_nombre}`, '',
    ...v.items.map((i) => `• ${cant(i.cantidad)} ${i.descripcion}: ${num(i.total)}`), '',
    ...(v.descuento ? [`Descuento: -${num(v.descuento)}`] : []), ...(v.impuesto ? [`${c.impuesto_nombre}: ${num(v.impuesto)}`] : []),
    `*Total: ${dinero(v.total)}*`, v.condicion === 'credito' ? `Crédito, vence ${v.vence ? fecha(v.vence) : ''}` : 'Contado', '', c.pie]
  // Solo se usa el número si trae código de país; si no, WhatsApp deja elegir el contacto.
  const t = telefono.trim().startsWith('+') ? telefono.replace(/\D/g, '') : ''
  window.open(`https://wa.me/${t}?text=${encodeURIComponent(l.join('\n'))}`, '_blank', 'noopener')
}
