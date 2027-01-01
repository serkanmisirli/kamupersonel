package com.kpssilanbul.app;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.javascriptengine.JavaScriptIsolate;
import androidx.javascriptengine.JavaScriptSandbox;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Arka plan ilan kontrolu (WorkManager). Firebase ve sunucu yok.
 *
 * Gunde bir kez, 09.00-22.00 arasinda: ilan dosyasini (veri.json) indirir, sitede eksik kalan ilanlarin
 * bilgisini Kariyer Kapisi'ndan ister (yalniz ilan numarasi gider), adaylari eslestirir ve uyan yeni ilan varsa
 * tek bir ozet bildirim gosterir. Eslestirme uygulamadaki kodun aynisidir: eslestir.js ve kariyerkapisi.js,
 * telefonun JavaScript motorunda (androidx.javascriptengine) calistirilir.
 *
 * Aday bilgileri WebView'in deposunu arka planda okuyamadigi icin uygulama onlari "bildirim" tercih dosyasina yazar
 * (BildirimPlugin). Bu dosya telefondan cikmaz; bildirim kapatilinca silinir.
 */
public class BildirimIsi extends Worker {

    static final String AD = "ilan-kontrol";
    static final String KANAL = "yeni_ilan";
    static final String TERCIH = "bildirim";
    static final String KK_DOSYA = "arka-kk.json";
    private static final String ETIKET = "KPSS";
    private static final String UA = "Mozilla/5.0 (compatible; ilan-kontrol/1.0)";
    private static final String API = "https://api.kariyerkapisi.gov.tr/api/";
    // JavaScript motoruna tek seferde gonderilen en uzun metin (telefonun ic kopru siniri icin)
    private static final int PARCA = 100_000;
    // Bir kontrolde Kariyer Kapisi'na sorulan en fazla ilan
    private static final int SINIR = 20;

    public BildirimIsi(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences sp = c.getSharedPreferences(TERCIH, Context.MODE_PRIVATE);
        if (!sp.getBoolean("acik", false)) return Result.success();
        // Izin yoksa ya da kullanici bildirimleri ayarlardan kapattiysa hic calisma
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return Result.success();
        // 22.00-09.00 arasi bildirim gonderilmez; is birkac saat sonra yeniden dener
        int saat = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if (saat < 9 || saat >= 22) return Result.success();
        String bugun = bugun();
        if (bugun.equals(sp.getString("sonKontrol", ""))) return Result.success();
        String url = sp.getString("veriUrl", "");
        if (!url.startsWith("https://") || !JavaScriptSandbox.isSupported()) return Result.success();
        try {
            kontrol(c, sp, url, bugun);
        } catch (Exception e) {
            // Internet yok ya da dosya okunamadi: sonKontrol yazilmadigi icin sonraki calismada yeniden denenir
            Log.w(ETIKET, "Ilan kontrolu yapilamadi", e);
        }
        return Result.success();
    }

    private void kontrol(Context c, SharedPreferences sp, String url, String bugun) throws Exception {
        String veri = istek(url, null);
        if (veri == null) throw new IOException("ilan dosyasi bos");
        try (JavaScriptSandbox kum = JavaScriptSandbox.createConnectedInstanceAsync(c).get(30, TimeUnit.SECONDS);
             JavaScriptIsolate js = kum.createIsolate()) {
            calistir(js, varlik(c, "public/kariyerkapisi.js") + "\n;\"ok\"");
            calistir(js, varlik(c, "public/eslestir.js") + "\n;\"ok\"");
            calistir(js, "globalThis.BUGUN=" + JSONObject.quote(bugun) + ";\"ok\"");
            degisken(js, "__veri", veri);
            degisken(js, "__kk", kkOku(c));
            JSONArray sor = new JSONArray(calistir(js, "ARKA.hazirla(__veri,__kk," + SINIR + ")"));
            calistir(js, "globalThis.__veri=null;globalThis.__kk=null;\"ok\"");

            // Sitede son tarihi ve kadrosu eksik ilanlar: telefon Kariyer Kapisi'ndan tamamlar
            for (int k = 0; k < sor.length(); k++) {
                String guid = sor.getString(k);
                String d, alt = null;
                try {
                    d = istek(API + "ilan/GetIlanPreviewPublic", "{\"ilanGuid\":" + JSONObject.quote(guid) + "}");
                    if (d != null && bitTarihVar(d)) {
                        alt = istek(API + "altilan/GetAltIlanInfoByIlanIdPublic", "{\"ilanGuid\":" + JSONObject.quote(guid) + "}");
                    }
                } catch (IOException e) {
                    Log.w(ETIKET, "Kariyer Kapisi acilmadi, kalanlar sonraki kontrolde", e);
                    break;
                }
                degisken(js, "__d", d);
                degisken(js, "__a", alt);
                calistir(js, "ARKA.cevap(" + JSONObject.quote(guid) + ",__d,__a)");
                Thread.sleep(300);
            }
            calistir(js, "globalThis.__d=null;globalThis.__a=null;\"ok\"");

            degisken(js, "__aday", sp.getString("adaylar", "[]"));
            degisken(js, "__gor", sp.getString("gorulen", "[]"));
            degisken(js, "__bil", sp.getString("bildirilen", "[]"));
            JSONObject sonuc = new JSONObject(calistir(js, "ARKA.bul(__aday,__gor,__bil)"));

            // Guncel Kariyer Kapisi kayitlari sonraki kontrol icin saklanir
            StringBuilder kk = new StringBuilder();
            for (int n = 0; ; n++) {
                String p = calistir(js, "ARKA.parca(" + n + "," + PARCA + ")");
                if (p.isEmpty()) break;
                kk.append(p);
            }
            kkYaz(c, kk.toString());

            JSONArray yeni = sonuc.getJSONArray("yeni");
            // Listede artik olmayan ilanlar "bildirilen"den dusurulmus halde gelir
            JSONArray bildirilen = sonuc.getJSONArray("bildirilen");
            SharedPreferences.Editor e = sp.edit().putString("sonKontrol", bugun);
            // Gunde en fazla bir ozet bildirim; bildirilen ilan listeye girer ve bir daha bildirilmez
            if (yeni.length() > 0 && !bugun.equals(sp.getString("sonBildirim", ""))) {
                bildir(c, yeni.length(), sonuc.optBoolean("tek", true), sonuc.getJSONArray("kurumlar"));
                for (int k = 0; k < yeni.length(); k++) bildirilen.put(yeni.getString(k));
                e.putString("sonBildirim", bugun);
            }
            e.putString("bildirilen", bildirilen.toString()).apply();
        }
    }

    /** Bildirim kanali: "Yeni ilanlar". Kullanici telefon ayarlarindan ayrica kapatabilir. */
    static void kanalKur(Context c) {
        NotificationChannel k = new NotificationChannel(KANAL, "Yeni ilanlar", NotificationManager.IMPORTANCE_DEFAULT);
        k.setDescription("Sana uyan yeni ilan olunca günde en fazla bir özet");
        NotificationManager y = c.getSystemService(NotificationManager.class);
        if (y != null) y.createNotificationChannel(k);
    }

    @SuppressLint("MissingPermission") // izin doWork basinda areNotificationsEnabled ile denetlendi
    private static void bildir(Context c, int sayi, boolean tek, JSONArray kurumlar) {
        kanalKur(c);
        Intent ac = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent dokun = ac == null ? null
            : PendingIntent.getActivity(c, 0, ac, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String baslik = (tek ? "Sana" : "Adaylarına") + " uyan " + sayi + " yeni ilan var";
        StringBuilder m = new StringBuilder();
        int goster = Math.min(3, kurumlar.length());
        for (int i = 0; i < goster; i++) {
            if (i > 0) m.append(", ");
            m.append(kurumlar.optString(i));
        }
        if (kurumlar.length() > goster) m.append(" ve ").append(kurumlar.length() - goster).append(" kurum daha");
        String metin = m.toString();
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, KANAL)
            .setSmallIcon(R.drawable.ic_bildirim)
            .setColor(0xFF0B5CAB)
            .setContentTitle(baslik)
            .setContentText(metin)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(metin + "\nŞartları resmi ilandan teyit et."))
            .setAutoCancel(true);
        if (dokun != null) b.setContentIntent(dokun);
        try {
            NotificationManagerCompat.from(c).notify(1, b.build());
        } catch (SecurityException e) {
            Log.w(ETIKET, "Bildirim izni yok", e);
        }
    }

    private static String bugun() {
        Calendar g = Calendar.getInstance();
        return String.format(Locale.ROOT, "%04d-%02d-%02d", g.get(Calendar.YEAR), g.get(Calendar.MONTH) + 1, g.get(Calendar.DAY_OF_MONTH));
    }

    private static boolean bitTarihVar(String d) {
        try {
            Object o = new JSONObject(d).opt("bitTarih");
            return o != null && o != JSONObject.NULL && !String.valueOf(o).isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private static String calistir(JavaScriptIsolate js, String kod) throws Exception {
        return js.evaluateJavaScriptAsync(kod).get(60, TimeUnit.SECONDS);
    }

    /** Uzun metni JavaScript'te bir degiskene parca parca yazar (null: degisken null olur). */
    private static void degisken(JavaScriptIsolate js, String ad, String deger) throws Exception {
        if (deger == null) {
            calistir(js, "globalThis." + ad + "=null;\"ok\"");
            return;
        }
        calistir(js, "globalThis." + ad + "=\"\";\"ok\"");
        int i = 0;
        while (i < deger.length()) {
            int j = Math.min(deger.length(), i + PARCA);
            // Emoji gibi iki parcali karakter ikiye bolunmesin
            if (j < deger.length() && Character.isHighSurrogate(deger.charAt(j - 1))) j--;
            calistir(js, "globalThis." + ad + "+=" + JSONObject.quote(deger.substring(i, j)) + ";\"ok\"");
            i = j;
        }
    }

    /** GET (govde null) ya da JSON POST. 204/404: ilan kaldirilmis, null doner. */
    private static String istek(String adres, String govde) throws IOException {
        HttpURLConnection b = (HttpURLConnection) new URL(adres).openConnection();
        try {
            b.setConnectTimeout(15000);
            b.setReadTimeout(20000);
            b.setUseCaches(false);
            b.setRequestProperty("User-Agent", UA);
            if (govde != null) {
                b.setRequestMethod("POST");
                b.setDoOutput(true);
                b.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = b.getOutputStream()) {
                    o.write(govde.getBytes(StandardCharsets.UTF_8));
                }
            }
            int durum = b.getResponseCode();
            if (durum == 204 || durum == 404) return null;
            if (durum < 200 || durum > 299) throw new IOException("durum " + durum);
            try (InputStream i = b.getInputStream()) {
                String t = new String(hepsi(i), StandardCharsets.UTF_8);
                return t.trim().isEmpty() ? null : t;
            }
        } finally {
            b.disconnect();
        }
    }

    private static byte[] hepsi(InputStream i) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] t = new byte[16384];
        for (int n; (n = i.read(t)) > 0; ) o.write(t, 0, n);
        return o.toByteArray();
    }

    private static String varlik(Context c, String yol) throws IOException {
        try (InputStream i = c.getAssets().open(yol)) {
            return new String(hepsi(i), StandardCharsets.UTF_8);
        }
    }

    private static String kkOku(Context c) {
        try (InputStream i = c.openFileInput(KK_DOSYA)) {
            return new String(hepsi(i), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "{}";
        }
    }

    private static void kkYaz(Context c, String t) {
        try (FileOutputStream o = c.openFileOutput(KK_DOSYA, Context.MODE_PRIVATE)) {
            o.write(t.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.w(ETIKET, "Kayit yazilamadi", e);
        }
    }
}
