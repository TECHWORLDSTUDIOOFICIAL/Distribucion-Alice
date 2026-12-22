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

## Usuarios y acceso

1. El correo y la contraseña del administrador autorizan el equipo una sola vez (`usuarios` → `abrir`). En el equipo no queda la sesión del administrador, solo una llave de equipo que se puede revocar.
2. En el panel cada persona elige su nombre y escribe su código de 4 a 6 números (`entrar`). El servidor lo revisa, limita los intentos y entrega una sesión propia de esa persona.
3. Sin internet se compara con una huella del código guardada en el equipo, solo para quien ya entró antes ahí.

Los permisos están en `perfiles.permisos` y los aplica la base de datos (`private.puede`). La lista y sus textos están en `PERMISOS` (`src/lib/db.ts`). Una venta o cobro hecho sin internet por alguien a quien ya se le quitó el permiso no se rechaza: queda marcado para revisión.

## Aplicación Android

Es el mismo sistema dentro de un APK (Capacitor 8, Android 7 o superior). Lo propio de Android está en `android/app/src/main/java/com/distribucionalice/app/`:

- `EquipoPlugin.java`: impresión Bluetooth ESC/POS y diálogo de impresión.
- `EnvioWorker.java`: envía lo pendiente con la app cerrada cuando vuelve internet. Si la sesión venció, avisa.

Para publicar una versión nueva: suba `version` en `package.json`, compile y haga push. La app avisa a los teléfonos.

```bash
ALICE_LLAVE=/ruta/alice.jks ALICE_CLAVE=... ./android/compilar.sh
```

El APK queda en `descargas/` y se publica junto con la web. **La llave de firma no está en el repositorio y no se puede reponer:** sin ella los teléfonos no aceptan actualizaciones y habría que desinstalar, lo que borra las ventas sin enviar.
