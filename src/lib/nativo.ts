import { Capacitor, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Share } from '@capacitor/share'
import { Directory, Filesystem } from '@capacitor/filesystem'

export const esNativo = Capacitor.isNativePlatform()
export const VERSION = __VERSION__
const SITIO = 'https://techworldstudiooficial.github.io/Distribucion-Alice/'
export const ENLACE_APK = `${SITIO}descargas/Distribucion-Alice.apk`

export interface Bluetooth { mac: string; nombre: string }
export const Equipo = registerPlugin<{
  impresoras(): Promise<{ lista: Bluetooth[] }>
  imprimirBluetooth(o: { mac: string; datos: string }): Promise<void>
  imprimirSistema(o: { nombre: string; ancho: number; alto: number }): Promise<void>
  ajustesBluetooth(): Promise<void>
  pendientes(o: { usuario: string; datos: string }): Promise<void>
  permitirAvisos(): Promise<void>
}>('Equipo')

export function aBase64(b: Uint8Array) {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

/** En la web descarga; en Android abre "Compartir" para guardar, abrir o mandar el archivo. */
export async function guardarArchivo(blob: Blob, nombre: string) {
  if (esNativo) {
    const data = aBase64(new Uint8Array(await blob.arrayBuffer()))
    const { uri } = await Filesystem.writeFile({ path: nombre, data, directory: Directory.Cache })
    await Share.share({ title: nombre, files: [uri], dialogTitle: 'Guardar o enviar' }).catch((e: Error) => { if (!/cancel/i.test(e.message)) throw e })
    return
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export function iniciarNativo() {
  if (!esNativo) return
  void App.addListener('backButton', () => {
    // Atrás cierra primero lo que esté abierto encima, luego navega y al final deja la app en segundo plano.
    const ventana = [...document.querySelectorAll<HTMLElement>('.ventana')].pop()
    const cerrar = ventana?.querySelector<HTMLElement>('header .icono') ?? document.querySelector<HTMLElement>('.carrito.abierto > .soloMovil .icono')
    if (cerrar) cerrar.click()
    else if (location.hash.length > 2) history.back()
    else void App.minimizeApp()
  })
  void App.addListener('resume', () => dispatchEvent(new Event('alice:volver')))
}

/** Devuelve la versión publicada si es más nueva que la instalada. */
export async function versionNueva(): Promise<string | null> {
  if (!esNativo) return null
  try {
    const { version } = await (await fetch(`${SITIO}descargas/version.json?t=${Date.now()}`)).json()
    const n = (v: string) => v.split('.').reduce((s, x) => s * 1000 + Number(x), 0)
    return n(version) > n(VERSION) ? version : null
  } catch { return null }
}
