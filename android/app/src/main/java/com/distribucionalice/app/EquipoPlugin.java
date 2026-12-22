package com.distribucionalice.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Lo que el navegador no puede hacer: Bluetooth directo, diálogo de impresión y envío en segundo plano. */
@CapacitorPlugin(
    name = "Equipo",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "avisos", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
@SuppressLint("MissingPermission") // cada método pide el permiso antes de usar Bluetooth
public class EquipoPlugin extends Plugin {

    private static final UUID PUERTO_SERIE = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    // Un solo hilo: dos tickets seguidos se imprimen en orden y no compiten por la conexión.
    private final ExecutorService cola = Executors.newSingleThreadExecutor();

    private boolean falta(String alias, int desde) {
        return Build.VERSION.SDK_INT >= desde && getPermissionState(alias) != PermissionState.GRANTED;
    }

    private BluetoothAdapter adaptador() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    @PluginMethod
    public void impresoras(PluginCall call) {
        if (falta("bluetooth", 31)) requestPermissionForAlias("bluetooth", call, "trasPermiso");
        else listar(call);
    }

    @PluginMethod
    public void imprimirBluetooth(PluginCall call) {
        if (falta("bluetooth", 31)) requestPermissionForAlias("bluetooth", call, "trasPermiso");
        else enviar(call);
    }

    @PermissionCallback
    private void trasPermiso(PluginCall call) {
        if (falta("bluetooth", 31)) call.reject("Permita el acceso a \"Dispositivos cercanos\" en los ajustes de la aplicación");
        else if (call.getMethodName().equals("impresoras")) listar(call);
        else enviar(call);
    }

    private void listar(PluginCall call) {
        BluetoothAdapter a = adaptador();
        if (a == null) { call.reject("Este equipo no tiene Bluetooth"); return; }
        if (!a.isEnabled()) { call.reject("Encienda el Bluetooth"); return; }
        JSArray l = new JSArray();
        for (BluetoothDevice d : a.getBondedDevices()) {
            JSObject o = new JSObject();
            o.put("mac", d.getAddress());
            o.put("nombre", d.getName() == null ? d.getAddress() : d.getName());
            l.put(o);
        }
        JSObject r = new JSObject();
        r.put("lista", l);
        call.resolve(r);
    }

    private void enviar(PluginCall call) {
        final String mac = call.getString("mac"), datos = call.getString("datos");
        final BluetoothAdapter a = adaptador();
        if (mac == null || datos == null || !BluetoothAdapter.checkBluetoothAddress(mac)) { call.reject("Elija la impresora de nuevo"); return; }
        if (a == null || !a.isEnabled()) { call.reject("Encienda el Bluetooth"); return; }
        cola.execute(() -> {
            BluetoothSocket s = null;
            try {
                byte[] b = Base64.decode(datos, Base64.DEFAULT);
                s = conectar(a.getRemoteDevice(mac));
                OutputStream o = s.getOutputStream();
                // Las portátiles tienen poca memoria: se envía por partes para que no se pierdan líneas.
                for (int i = 0; i < b.length; i += 1024) {
                    o.write(b, i, Math.min(1024, b.length - i));
                    o.flush();
                    Thread.sleep(25);
                }
                // Cerrar antes de que termine de recibir corta el final del ticket.
                Thread.sleep(Math.min(3000, 600 + b.length / 40));
                call.resolve();
            } catch (IOException e) {
                call.reject("No se pudo conectar con la impresora. Revise que esté encendida, cerca y con papel");
            } catch (Exception e) {
                call.reject("No se pudo imprimir: " + e.getMessage());
            } finally {
                if (s != null) try { s.close(); } catch (IOException ignored) {}
            }
        });
    }

    private BluetoothSocket conectar(BluetoothDevice d) throws IOException {
        BluetoothSocket s = d.createRfcommSocketToServiceRecord(PUERTO_SERIE);
        try { s.connect(); return s; } catch (IOException e) { s.close(); }
        // Muchas impresoras económicas solo aceptan el modo sin cifrado.
        s = d.createInsecureRfcommSocketToServiceRecord(PUERTO_SERIE);
        try { s.connect(); return s; } catch (IOException e) { s.close(); throw e; }
    }

    @PluginMethod
    public void ajustesBluetooth(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
        call.resolve();
    }

    /** Diálogo de impresión de Android. Usa la misma hoja de estilos de impresión de la web. */
    @PluginMethod
    public void imprimirSistema(PluginCall call) {
        final double ancho = call.getDouble("ancho", 80.0), alto = call.getDouble("alto", 200.0);
        getActivity().runOnUiThread(() -> {
            PrintManager m = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (m == null) { call.reject("Este equipo no puede imprimir"); return; }
            String n = call.getString("nombre", "Documento");
            PrintAttributes p = new PrintAttributes.Builder()
                .setMediaSize(new PrintAttributes.MediaSize("alice", "Alice", (int) Math.round(ancho / 25.4 * 1000), (int) Math.round(alto / 25.4 * 1000)))
                .setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
            m.print(n, getBridge().getWebView().createPrintDocumentAdapter(n), p);
            call.resolve();
        });
    }

    /** Guarda una copia de lo pendiente para enviarlo en segundo plano, o la borra si ya no queda nada. */
    @PluginMethod
    public void pendientes(PluginCall call) {
        EnvioWorker.guardar(getContext(), call.getString("usuario", ""), call.getString("datos", ""));
        call.resolve();
    }

    @PluginMethod
    public void permitirAvisos(PluginCall call) {
        if (falta("avisos", 33)) requestPermissionForAlias("avisos", call, "trasAvisos");
        else call.resolve();
    }

    @PermissionCallback
    private void trasAvisos(PluginCall call) { call.resolve(); }

    @Override
    protected void handleOnResume() { super.handleOnResume(); EnvioWorker.quitarAviso(getContext()); }

    @Override
    protected void handleOnStop() { super.handleOnStop(); EnvioWorker.programar(getContext()); }

    @Override
    protected void handleOnDestroy() { cola.shutdown(); super.handleOnDestroy(); }
}
