package com.kpssilanbul.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import androidx.javascriptengine.JavaScriptSandbox;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.TimeUnit;

/**
 * "Bana uyan yeni ilan olunca bildir" anahtari. Varsayilan kapali.
 * Acilinca bildirim izni istenir (Android 13+), arka plan isi (BildirimIsi) kurulur ve adaylar
 * arka plan isinin okuyabilecegi yerel tercih dosyasina yazilir. Kapatilinca is iptal edilir ve bu kopya silinir.
 */
@CapacitorPlugin(
    name = "Bildirim",
    permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "bildirim")
)
public class BildirimPlugin extends Plugin {

    private SharedPreferences tercih() {
        return getContext().getSharedPreferences(BildirimIsi.TERCIH, Context.MODE_PRIVATE);
    }

    private boolean izinVar() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    @PluginMethod
    public void durum(PluginCall call) {
        JSObject r = new JSObject();
        r.put("destek", JavaScriptSandbox.isSupported());
        r.put("acik", tercih().getBoolean("acik", false));
        r.put("izin", izinVar());
        call.resolve(r);
    }

    @PluginMethod
    public void ac(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("bildirim") != PermissionState.GRANTED) {
            requestPermissionForAlias("bildirim", call, "izinSonuc");
            return;
        }
        kur(call);
    }

    @PermissionCallback
    private void izinSonuc(PluginCall call) {
        if (getPermissionState("bildirim") == PermissionState.GRANTED) {
            kur(call);
            return;
        }
        JSObject r = new JSObject();
        r.put("acik", false);
        r.put("izin", false);
        call.resolve(r);
    }

    private void kur(PluginCall call) {
        if (!JavaScriptSandbox.isSupported()) {
            call.reject("Bu telefonda arka plan kontrolü desteklenmiyor");
            return;
        }
        SharedPreferences.Editor e = tercih().edit().putBoolean("acik", true).remove("sonKontrol");
        yaz(e, call);
        // Acildigi andaki ilanlar bildirilmez; yalniz bundan sonra gelen yeni ilanlar
        String bildirilen = call.getString("bildirilen");
        if (bildirilen != null) e.putString("bildirilen", bildirilen);
        e.apply();
        BildirimIsi.kanalKur(getContext());
        // Is birkac saatte bir uyanir; gunde bir kez ve 09.00-22.00 arasinda kontrol eder. Saati Android belirler
        PeriodicWorkRequest is = new PeriodicWorkRequest.Builder(BildirimIsi.class, 6, TimeUnit.HOURS)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork(BildirimIsi.AD, ExistingPeriodicWorkPolicy.UPDATE, is);
        JSObject r = new JSObject();
        r.put("acik", true);
        r.put("izin", izinVar());
        call.resolve(r);
    }

    @PluginMethod
    public void kapat(PluginCall call) {
        WorkManager.getInstance(getContext()).cancelUniqueWork(BildirimIsi.AD);
        // Aday kopyasi ve kayitlar silinir; yalniz "bugun bildirim gitti" bilgisi kalir (gunde en fazla bir bildirim)
        String son = tercih().getString("sonBildirim", "");
        tercih().edit().clear().putString("sonBildirim", son).apply();
        getContext().deleteFile(BildirimIsi.KK_DOSYA);
        call.resolve();
    }

    /** Uygulama adaylari ya da gorulen ilanlari degisince cagirir; bildirim kapaliysa hicbir sey yazilmaz. */
    @PluginMethod
    public void kaydet(PluginCall call) {
        if (tercih().getBoolean("acik", false)) {
            SharedPreferences.Editor e = tercih().edit();
            yaz(e, call);
            e.apply();
        }
        call.resolve();
    }

    private static void yaz(SharedPreferences.Editor e, PluginCall call) {
        for (String k : new String[] { "adaylar", "gorulen", "veriUrl" }) {
            String v = call.getString(k);
            if (v != null) e.putString(k, v);
        }
    }
}
