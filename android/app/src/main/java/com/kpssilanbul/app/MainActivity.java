package com.kpssilanbul.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Uygulamanin kendi eklentileri, super.onCreate'ten once kaydedilmeli
        registerPlugin(TakvimPlugin.class);
        registerPlugin(BildirimPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
