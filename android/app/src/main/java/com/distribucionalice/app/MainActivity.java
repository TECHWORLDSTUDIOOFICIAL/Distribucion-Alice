package com.distribucionalice.app;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static long ultimaCaida;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(EquipoPlugin.class);
        super.onCreate(savedInstanceState);
        // En teléfonos con poca memoria Android puede cerrar el motor web: se vuelve a cargar en vez de cerrar la app.
        // Las ventas y el borrador ya están guardados en el teléfono.
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                long ahora = SystemClock.elapsedRealtime();
                boolean seguida = ultimaCaida > 0 && ahora - ultimaCaida < 60000; // si vuelve a caer enseguida, no insistir
                ultimaCaida = ahora;
                if (seguida) return false;
                recreate();
                return true;
            }
        });
    }
}
