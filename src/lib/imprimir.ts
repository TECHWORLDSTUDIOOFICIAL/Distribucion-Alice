import type { Config, Pago, Venta, Cliente } from './db'
import { cant, dinero, fecha, hora, num, METODOS } from './formato'

const e = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Imprime en el tamaño configurado. El alto del ticket se mide para no gastar papel de más. */
export function imprimir(html: string, papel: Config['papel']) {
  const caja = document.getElementById('impresion')!
  const carta = papel === 'carta'
  const ancho = carta ? 190 : papel === '58' ? 48 : 72
  caja.innerHTML = `<style>
    .doc{width:${ancho}mm;font:${carta ? '12px' : papel === '58' ? '10px' : '12px'}/1.4 Arial,sans-serif;color:#000;${carta ? 'margin:0 auto' : ''}}
    .doc h1{font-size:1.35em;margin:0;letter-spacing:0}.doc .c{text-align:center}.doc img{width:${carta ? '55mm' : '75%'};${carta ? '' : 'filter:grayscale(1) contrast(1.6)'}}
    .doc table{width:100%;border-collapse:collapse;margin:2mm 0}.doc td,.doc th{padding:.6mm 0;vertical-align:top;text-align:left;font-size:1em}
    .doc .d{text-align:right;white-space:nowrap;padding-left:2mm}.doc hr{border:0;border-top:1px dashed #000;margin:2mm 0}
    .doc .t td{font-size:1.25em;font-weight:700}.doc .x{border:2px solid #000;text-align:center;font-weight:700;padding:1mm;margin:2mm 0}
    .doc .firma{margin-top:12mm;border-top:1px solid #000;text-align:center;padding-top:1mm}
  </style><div class="doc">${html}</div>`
  // Medición fuera de pantalla; después vuelve a quedar oculto salvo al imprimir.
  caja.style.cssText = 'display:block;position:absolute;left:-9999px;top:0'
  const lanzar = () => {
    const mm = Math.ceil(caja.querySelector<HTMLElement>('.doc')!.offsetHeight * 0.2646) + 12
    caja.style.cssText = ''
    const st = document.createElement('style')
    st.textContent = `@page{size:${carta ? 'letter' : `${papel}mm ${Math.max(mm, 60)}mm`};margin:${carta ? '12mm' : '3mm'}}`
    document.head.append(st)
    addEventListener('afterprint', () => st.remove(), { once: true })
    window.print()
  }
  const img = caja.querySelector('img')
  if (img && !img.complete) { img.onload = lanzar; img.onerror = lanzar } else lanzar()
}

const encabezado = (c: Config) => `<div class="c"><img src="./logo.png" alt=""><br>${c.empresa !== 'Distribución Alice' ? `<b>${e(c.empresa)}</b><br>` : ''}
  ${[c.identificacion, c.direccion, c.telefono && `Tel. ${c.telefono}`].filter(Boolean).map(e).join('<br>')}</div><hr>`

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
