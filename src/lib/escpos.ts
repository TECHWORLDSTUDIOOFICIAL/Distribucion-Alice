/**
 * Convierte el mismo ticket HTML en una imagen de puntos para impresoras ESC/POS (203 dpi: 8 puntos por mm).
 * Al ir como imagen, el logo, los acentos y las columnas salen igual en cualquier marca.
 */
export async function ticketEnPuntos(doc: HTMLElement, estilos: string, util: number) {
  const ancho = Math.floor((util * 8) / 8) * 8, escala = ancho / ((util / 25.4) * 96)
  const alto = Math.ceil(doc.offsetHeight * escala)
  const copia = doc.cloneNode(true) as HTMLElement
  for (const img of copia.querySelectorAll('img')) {
    // Una imagen SVG no puede cargar archivos externos: el logo se incrusta.
    const b = await (await fetch(img.src)).blob()
    img.src = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = mal; r.readAsDataURL(b) })
  }
  const caja = document.createElement('div'); caja.append(copia)
  const css = document.createElement('style'); css.textContent = estilos; caja.prepend(css)
  const xml = new XMLSerializer().serializeToString(caja)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho / escala} ${alto / escala}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()

  const w = ancho / 8, puntos = new Uint8Array(w * alto), TRAMO = 1024
  const lienzo = document.createElement('canvas'); lienzo.width = ancho; lienzo.height = TRAMO
  const g = lienzo.getContext('2d', { willReadFrequently: true })!
  for (let y0 = 0; y0 < alto; y0 += TRAMO) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, ancho, TRAMO); g.drawImage(img, 0, -y0)
    const p = g.getImageData(0, 0, ancho, TRAMO).data
    for (let y = 0; y < TRAMO && y0 + y < alto; y++) for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4
      if (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11 < 165) puntos[(y0 + y) * w + (x >> 3)] |= 128 >> (x & 7)
    }
  }
  return { puntos, w, alto }
}

export function aEscpos({ puntos, w, alto }: { puntos: Uint8Array; w: number; alto: number }, cortar: boolean) {
  const partes: Uint8Array[] = [Uint8Array.of(0x1b, 0x40, 0x1b, 0x61, 0)] // reiniciar, alinear a la izquierda
  const FRANJA = 128 // franjas cortas: las portátiles tienen poca memoria
  for (let y = 0; y < alto; y += FRANJA) {
    const h = Math.min(FRANJA, alto - y)
    partes.push(Uint8Array.of(0x1d, 0x76, 0x30, 0, w & 255, w >> 8, h & 255, h >> 8), puntos.subarray(y * w, (y + h) * w))
  }
  partes.push(Uint8Array.of(0x1b, 0x64, 3)) // avanzar para poder cortar
  if (cortar) partes.push(Uint8Array.of(0x1d, 0x56, 66, 0))
  const r = new Uint8Array(partes.reduce((s, p) => s + p.length, 0)); let n = 0
  for (const p of partes) { r.set(p, n); n += p.length }
  return r
}
