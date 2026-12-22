import escribir from 'write-excel-file/universal'

export type Celda = string | number | Date
export interface Hoja { hoja: string; titulos: string[]; filas: Celda[][]; /** Columnas que llevan total al pie. */ suma?: number[]; ancho?: number }
const texto = (c: Celda) => (c instanceof Date ? '00/00/0000' : String(c))
export async function exportar(archivo: string, hojas: Hoja[]) {
  const celda = (v: Celda, negrita = false) => {
    const w = negrita ? { fontWeight: 'bold' as const } : {}
    return v === '' ? null : v instanceof Date ? { value: v, type: Date, format: 'dd/mm/yyyy', ...w } : typeof v === 'number' ? { value: v, type: Number, format: Number.isInteger(v) ? '#,##0' : '#,##0.00', ...w } : { value: v, type: String, ...w }
  }
  const blob = await escribir(hojas.map((h) => ({
    sheet: h.hoja, stickyRowsCount: 1,
    columns: h.titulos.map((t, i) => ({ width: h.ancho ?? Math.min(42, h.filas.slice(0, 300).reduce((m, f) => Math.max(m, texto(f[i] ?? '').length), t.length) + 3) })),
    data: [
      h.titulos.map((value) => ({ value, type: String, fontWeight: 'bold' as const, backgroundColor: '#0b4ea2', textColor: '#ffffff' })),
      ...h.filas.map((f) => f.map((v) => celda(v))),
      ...(h.suma?.length && h.filas.length ? [h.titulos.map((_, i) => i === 0 ? celda('TOTAL', true) : h.suma!.includes(i) ? celda(Math.round(h.filas.reduce((s, f) => s + (Number(f[i]) || 0), 0) * 1000) / 1000, true) : null)] : []),
    ],
  }))).toBlob()
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = archivo; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
