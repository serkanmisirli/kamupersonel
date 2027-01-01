package com.kpssilanbul.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.CalendarContract;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Calendar;
import java.util.TimeZone;

/**
 * "Takvime Ekle": telefonun takvim uygulamasini, etkinlik doldurulmus halde acar.
 * Kaydetmeyi kullanici kendisi yapar; bu yuzden takvim izni gerekmez.
 */
@CapacitorPlugin(name = "Takvim")
public class TakvimPlugin extends Plugin {

    @PluginMethod
    public void ekle(PluginCall call) {
        String baslik = call.getString("baslik", "");
        String tarih = call.getString("tarih", "");
        if (tarih == null || !tarih.matches("\\d{4}-\\d{2}-\\d{2}")) {
            call.reject("Tarih YYYY-AA-GG olmali");
            return;
        }
        // Tum gun etkinlikleri UTC gece yarisi ile verilir
        Calendar gun = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        gun.clear();
        gun.set(
            Integer.parseInt(tarih.substring(0, 4)),
            Integer.parseInt(tarih.substring(5, 7)) - 1,
            Integer.parseInt(tarih.substring(8, 10))
        );
        long bas = gun.getTimeInMillis();
        Intent niyet = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, baslik)
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, bas)
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, bas + 24L * 60 * 60 * 1000);
        try {
            getActivity().startActivity(niyet);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Takvim uygulamasi bulunamadi");
        }
    }
}
