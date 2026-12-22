# Distribución Alice

Sistema web de facturación en ruta, preventa, crédito, cobros e inventario. Funciona en computadora y celular, con y sin internet.

## Cómo está hecho
- **App:** React + TypeScript + Vite, instalable (PWA). Datos locales en IndexedDB (`src/lib/db.ts`) y envío automático (`src/lib/sync.ts`).
- **Servidor:** Supabase. El esquema, permisos y reglas están en `supabase/migrations`; la función `supabase/functions/usuarios` administra cuentas (se publica con `verify_jwt = false` porque valida la sesión por su cuenta).
- **Publicación:** cada cambio en `main` se publica en GitHub Pages (`.github/workflows/publicar.yml`). Requiere *Settings → Pages → Source: GitHub Actions*.

## Reglas importantes
- La app nunca escribe tablas de ventas, pagos o inventario directamente: usa funciones que validan y que se pueden reenviar sin duplicar.
- Cada equipo tiene su serie (`F02-000001`): dos equipos sin internet no repiten número.
- Una factura hecha sin internet que rompe una regla (existencia, crédito, precio) no se rechaza: se marca "Por revisar".

## Desarrollo
```bash
npm ci
npm run dev
```
Pruebas de la base en un Postgres local vacío:
```bash
cat supabase/tests/stub.sql supabase/migrations/*.sql supabase/tests/prueba.sql | psql -v ON_ERROR_STOP=1
```

## Aplicación Android

Es el mismo sistema dentro de un APK (Capacitor 8, Android 7 o superior). Lo propio de Android está en `android/app/src/main/java/com/distribucionalice/app/`:

- `EquipoPlugin.java`: impresión Bluetooth ESC/POS y diálogo de impresión.
- `EnvioWorker.java`: envía lo pendiente con la app cerrada cuando vuelve internet. Si la sesión venció, avisa.

Para publicar una versión nueva: suba `version` en `package.json`, compile y haga push. La app avisa a los teléfonos.

```bash
ALICE_LLAVE=/ruta/alice.jks ALICE_CLAVE=... ./android/compilar.sh
```

El APK queda en `descargas/` y se publica junto con la web. **La llave de firma no está en el repositorio y no se puede reponer:** sin ella los teléfonos no aceptan actualizaciones y habría que desinstalar, lo que borra las ventas sin enviar.
