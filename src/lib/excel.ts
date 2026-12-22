import escribir from 'write-excel-file/universal'

export interface Hoja { hoja: string; titulos: string[]; filas: (string | number)[][] }
export async function exportar(archivo: string, hojas: Hoja[]) {
  const blob = await escribir(hojas.map((h) => ({
    sheet: h.hoja, stickyRowsCount: 1,
    columns: h.titulos.map((t, i) => ({ width: Math.min(40, Math.max(t.length, ...h.filas.slice(0, 200).map((f) => String(f[i]).length)) + 3) })),
    data: [h.titulos.map((value) => ({ value, fontWeight: 'bold' as const, backgroundColor: '#e8f0fb' })), ...h.filas.map((f) => f.map((value) => typeof value === 'number' ? { value, type: Number, format: '#,##0.00' } : { value, type: String }))],
  }))).toBlob()
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = archivo; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
