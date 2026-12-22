package com.distribucionalice.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Envía lo pendiente cuando la app está cerrada y vuelve internet.
 * El servidor ignora lo que ya recibió, así que la app puede reenviarlo al abrirse sin duplicar.
 * Nunca renueva la sesión: si venció, avisa para que el vendedor abra la app.
 */
public class EnvioWorker extends Worker {

    private static final String TRABAJO = "envio", CANAL = "envio";
    private static final int AVISO = 1;

    public EnvioWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    private static SharedPreferences caja(Context c) { return c.getSharedPreferences("envio", Context.MODE_PRIVATE); }

    /** Una copia por usuario: cambiar de persona no pierde lo pendiente de la anterior. */
    static void guardar(Context c, String usuario, String datos) {
        SharedPreferences.Editor e = caja(c).edit().remove("datos"); // "datos" era la copia única de la versión 1.1
        if (datos == null || datos.isEmpty()) e.remove("datos_" + usuario); else e.putString("datos_" + usuario, datos);
        e.apply();
        if (caja(c).getAll().isEmpty()) WorkManager.getInstance(c).cancelUniqueWork(TRABAJO);
    }

    static void programar(Context c) {
        if (caja(c).getAll().isEmpty()) return;
        OneTimeWorkRequest r = new OneTimeWorkRequest.Builder(EnvioWorker.class)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(20, TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).build();
        WorkManager.getInstance(c).enqueueUniqueWork(TRABAJO, ExistingWorkPolicy.REPLACE, r);
    }

    static void quitarAviso(Context c) {
        WorkManager.getInstance(c).cancelUniqueWork(TRABAJO);
        NotificationManagerCompat.from(c).cancel(AVISO);
    }

    @NonNull
    @Override
    public Result doWork() {
        int faltan = 0;
        boolean repetir = false;
        for (Map.Entry<String, ?> x : caja(getApplicationContext()).getAll().entrySet()) {
            if (isStopped()) return Result.success();
            try {
                faltan += enviarTodo(x.getKey(), new JSONObject((String) x.getValue()));
            } catch (IOException e) {
                repetir = true;
            } catch (Exception e) {
                faltan++; // copia ilegible: la app la vuelve a escribir al abrirse
            }
        }
        if (repetir) return Result.retry();
        if (faltan > 0 && !isStopped()) avisar(faltan);
        return Result.success();
    }

    /** Devuelve cuántos documentos quedaron sin aceptar. Lanza IOException si conviene reintentar. */
    private int enviarTodo(String clave, JSONObject d) throws Exception {
        JSONArray cola = d.getJSONArray("cola");
        JSONArray quedan = new JSONArray();
        if (d.optLong("vence") * 1000 < System.currentTimeMillis() + 30000) return cola.length();
        boolean corte = false, ocupado = false;
        for (int i = 0; i < cola.length(); i++) {
            JSONObject doc = cola.getJSONObject(i);
            if (corte || isStopped()) { quedan.put(doc); continue; }
            int e;
            try { e = enviar(d, doc); } catch (IOException x) { e = 503; }
            if (e == 401) corte = true;
            if (e == 408 || e == 429 || e >= 500) corte = ocupado = true;
            if (e >= 300) quedan.put(doc); // los rechazos los muestra la app con su motivo
        }
        // Si la app se abrió mientras tanto, ella ya escribió una copia más nueva y manda esa.
        if (!isStopped()) {
            SharedPreferences.Editor ed = caja(getApplicationContext()).edit();
            if (quedan.length() == 0) ed.remove(clave); else ed.putString(clave, d.put("cola", quedan).toString());
            ed.commit();
        }
        if (ocupado) throw new IOException("Servidor ocupado");
        return quedan.length();
    }

    private int enviar(JSONObject d, JSONObject e) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(d.getString("url") + "/rest/v1/rpc/" + e.getString("funcion")).openConnection();
        try {
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", d.getString("clave"));
            c.setRequestProperty("Authorization", "Bearer " + d.getString("token"));
            try (OutputStream o = c.getOutputStream()) {
                o.write(new JSONObject().put("p", e.getJSONObject("datos")).toString().getBytes(StandardCharsets.UTF_8));
            }
            return c.getResponseCode();
        } finally { c.disconnect(); }
    }

    private void avisar(int n) {
        Context c = getApplicationContext();
        NotificationManagerCompat m = NotificationManagerCompat.from(c);
        if (!m.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) m.createNotificationChannel(new NotificationChannel(CANAL, "Ventas por enviar", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent p = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            m.notify(AVISO, new NotificationCompat.Builder(c, CANAL).setSmallIcon(R.drawable.ic_aviso).setColor(0xFF0B4EA2)
                .setContentTitle(n == 1 ? "Hay 1 documento por enviar" : "Hay " + n + " documentos por enviar")
                .setContentText("Ya hay internet. Abra la aplicación para enviarlos.").setContentIntent(p).setAutoCancel(true).build());
        } catch (SecurityException ignored) { /* el permiso se quitó entre la consulta y el aviso */ }
    }
}
