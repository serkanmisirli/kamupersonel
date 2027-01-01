# KPSS İlan Bul: Android hazırlık notu

## Çalışma kuralı
- Proje sahibi yazılımda yeni. Her adımı sade Türkçe anlat.
- Önce fikri tartış. “ekle” veya “uygula” denmeden değişiklik yapma.

## Dosyalar
- `www/index.html`: uygulamanın tamamı (tek dosya)
- `www/config.js`: veri adresi, destek ürünleri, form ve sponsor ayarları
- `www/veri.json`: ilanlar, haberler, ÖSYM takvimi
- `araclar/ilan-ekle.html`: veri.json düzenleme formu (uygulamaya girmez)
- `android/`: Capacitor 9 Android projesi (paket adı `com.kpssilanbul.app`). `www` değişince önce `npm run sync` çalıştır, sonra derle.
- `android/app/src/main/java/com/kpssilanbul/app/TakvimPlugin.java`: "Takvime Ekle" için Android takvimini açan küçük eklenti
- `www/eslestir.js`: eşleştirme kuralları (uyar, otomatik okuma durumu, veri temizleme, Kariyer Kapısı tamamlama kayıtları). Hem `index.html` hem arka plan bildirim işi kullanır. Sayfaya (document, localStorage) dokunan kod buraya girmez.
- `android/.../BildirimPlugin.java` (bildirim anahtarı, izin, adayların arka plana kopyası) ve `BildirimIsi.java` (WorkManager arka plan işi). Aşağıda "Bildirim kuralları".
- Üst çubuk: başlık `position:sticky` ve `env(safe-area-inset-top)` kadar iç boşlukla en üstte durur. Durum çubuğu simge rengi telefonun temasına göre Capacitor `SystemBars.setStyle` ile ayarlanır ("DARK" = açık renk simge, koyu tema için).
- `index.html` içindeki `let VERI=` satırı, internet yokken ilk açılışta kullanılan yedek kopyadır. Robot bu satıra dokunmaz (yalnızca elle girilen içerik ve ÖSYM takvimi); elle yapılan büyük değişikliklerden sonra eşitlenmeli.
- `robot/ilan-robotu.mjs`: ilan robotu (aşağıda). `.github/workflows/robot.yml` onu günde iki kez çalıştırır.
- `www/kariyerkapisi.js`: Kariyer Kapısı cevabını ilan biçimine çeviren ortak kod. Hem robot hem Android uygulaması kullanır; biri değişirse ikisi de aynı sonucu üretir. İçinde `sartOku` da var: resmi şart metninden öğrenim, KPSS puan türü/taban/yıl, yaş ve doğum tarihi sınırı, cinsiyet, ehliyet, belge, deneyim, yabancı dil, boy şartlarını okur (aşağıda "Otomatik şart okuma").

## Yayın (GitHub Pages)
- Depo: https://github.com/serkanmisirli/kamupersonel (public). Site: https://serkanmisirli.github.io/kamupersonel/
- Tüm proje bu depoda durur; site olarak yalnızca `www` klasörü yayınlanır.
- `.github/workflows/site.yml`: `www` her değiştiğinde siteyi yeniden yayınlar. `veri.json` bozuksa yayın durur, eski site yayında kalır.
- İlk kurulumda GitHub'da bir kez: Settings > Pages > Source: "GitHub Actions".
- İlan güncellerken yeni `veri.json`, GitHub'da `www` klasörünün İÇİNE yüklenmeli (kök klasöre değil).
- Commit'lerde kişisel e-posta değil, GitHub'ın `...@users.noreply.github.com` adresi kullanılır (depo ayarı: `git config user.email`).
- `config.js` içindeki `veriUrl` ve `siteUrl` yayındaki adresleri gösteriyor; uygulama her açılışta ilanları siteden çeker, yeni ilan için APK gerekmez.

## İlan robotu
- Kaynak: Kariyer Kapısı resmi RSS (`https://kariyerkapisi.gov.tr/RSS`) + herkese açık ilan servisi (`api.kariyerkapisi.gov.tr/api/ilan/GetIlanPreviewPublic` ve `altilan/GetAltIlanInfoByIlanIdPublic`, POST `{ilanGuid}`). Kurumlar personel alımlarını burada ilan etmek zorunda.
- Günde iki kez (08.17 ve 17.17) çalışır; değişiklik varsa `www/veri.json`'u kaydeder ve "Siteyi yayinla" akışını başlatır. Elle: GitHub > Actions > Ilan robotu > Run workflow.
- Alınmayan türler: akademik (öğretim üyesi/görevlisi, araştırma görevlisi), askeri, yurt dışı eğitim, belge başvurusu, görevde yükselme, yeterlik.
- Robot ilanı: `source_type:"kariyerkapisi"`, `islenmedi:true`, kadro adı, il, kişi sayısı ve resmi şart metni (`ek`). Robot şart çıkarmaz ve dosyaya şart yazmaz; şartları uygulama açılışta `sartOku` ile okur (aşağıda).
- Robot elle girilen ilanlara ve `islenmedi` alanı olmayan (şartları işlenmiş) ilanlara dokunmaz. İşlenmemiş ilanları günde bir kez yeniler, RSS'ten düşüp kurumca kaldırılanı siler, süresi dolanı 30 gün sonra çıkarır.
- Bir ilanın şartlarını işlemek için: `araclar/ilan-ekle.html` > "Yayındaki veri.json'u getir" > Düzenle > şartları gir > "Şartlar henüz işlenmedi" işaretini kaldır > indir > GitHub'da `www` içine yükle. Her zaman yayındaki en yeni dosyayla başla; eski dosya yüklenirse robotun son eklediği ilanlar bir sonraki çalışmaya kadar kaybolur.
- Kariyer Kapısı biçimi değişirse robot hata verir ve dosyaya dokunmaz; GitHub e-postayla haber verir.
- DİKKAT: GitHub sunucularından `api.kariyerkapisi.gov.tr`'ye bağlanılamıyor (adres çözülüyor, bağlantı zaman aşımı; yurt dışı engeli). RSS açılıyor. Bu yüzden GitHub'daki robot yeni ilanı yalnızca RSS bilgisiyle ekler (`detayEksik:true`, son tarih yok) ve uyarı yazar.
- Android uygulaması `detayEksik` ilanların son tarih ve kadrolarını telefondan, doğrudan Kariyer Kapısı servisinden tamamlar (Capacitor'un yerel `CapacitorHttp` eklentisi; tarayıcıdaki CORS engeline takılmaz). Yalnızca ilan numarası gönderilir. Sonuç telefonda `kkDetay` anahtarında saklanır; her ilan bir kez sorulur, 3 günde bir yenilenir, listeden düşen ilanın kaydı silinir. Tamamlanan ilan `kkTamam:1` işareti taşır (kayıt bu sayede silinmez; site ilanı kendisi tamamlarsa işaret kalkar ve kayıt silinir). Kurallar `eslestir.js`'te (`kkUygula`, `kkSor`, `kkKayit`, `kkYerine`). Sitede (tarayıcıda) bu ilanlar eksik kalır.
- Site için de tamamlamak istenirse: Türkiye'deki bir bilgisayardan önce `git pull`, sonra `node robot/ilan-robotu.mjs`, sonra `www/veri.json` gönder.
- Sonra eklenebilecek kaynaklar: memurlar.net haberleri (yalnızca başlık + link; içerik telifli), İŞKUR kamu işçi ilanları (form ile listeleniyor, zor).
- Herkese açık depolarda zamanlanmış akışlar 60 gün hiç değişiklik olmazsa durur; robot her gün kayıt yaptığı için normalde durmaz. Durursa Actions sekmesinden yeniden açılır.

## APK derleme (Windows)
- Java: `E:\dev\jdk21` (tam JDK 21). PhpStorm'un Java'sı olmaz, içinde `jlink` yok. Android SDK ve Android Studio da `E:\dev` altında.
- Proje yolunda "İ" harfi var; `android/gradle.properties` içinde `android.overridePathCheck=true` bu yüzden duruyor.
```
cd android
set JAVA_HOME=E:\dev\jdk21
gradlew.bat assembleDebug
```
- Çıktı: `android/app/build/outputs/apk/debug/app-debug.apk` (deneme APK'sı; Play'e yüklenmez, Play için imzalı AAB gerekir).

## Değişmez kararlar
- Üyelik yok, sunucu yok. Aday profili, favoriler ve başvurular yalnızca cihazda.
- Firebase, analitik, reklam SDK’sı, sayaç ve takip parametresi yok.
- E-posta adresi uygulamada görünmez; bildirim ve iletişim form ile.
- Destek yalnızca Google Play Billing (1x/3x/5x), serbest tutar ve dış bağış linki yok.

## Yapılacaklar (sırayla)
1. ✅ Capacitor ile Android projesi; `www` klasörünü paketle.
2. ✅ `config.js` içindeki `veriUrl` alanına yayındaki veri.json adresini yaz (GitHub Pages). Boşsa uygulama paketteki eski dosyayı okur. Aynı yerdeki `siteUrl` alanına da site adresini yaz; paylaş linkleri onu kullanır.
3. ✅ Geri tuşu: önce açık menü/paneli kapatır, sonra sayfa geçmişinde geri gider, ana sayfada uygulamadan çıkar.
4. ✅ Dış linkler sistem tarayıcısında açılıyor (Capacitor bunu kendisi yapıyor).
5. ✅ Takvime Ekle: Android `ACTION_INSERT` (takvim izni istemez).
6. ✅ Bildirim (aşağıda).
7. Play Billing: ürün kimlikleri `config.js` ile aynı; satın almayı onayla ve tüket. Hazır olunca `config.js` içinde `destekAcik:true`.
8. Yayın için imzalı AAB: imza anahtarını (keystore) güvenli yerde sakla; kaybolursa güncelleme yapılamaz.
9. ✅ İlan robotu (Kariyer Kapısı), yukarıda.

## Eşleştirme kuralları (uyar)
- Şartı olan kadro, profilde o bilgi yoksa uygun sayılmaz (cinsiyet, boy-kilo, ehliyet, belge, deneyim, YDS).
- Yaş, doğum tarihinden ilanın son başvuru gününe göre hesaplanır. Eski profillerde doğum tarihi yoksa girilen yaş kullanılır.
- İlanda `kpssYil` varsa ve kadro KPSS istiyorsa, profildeki KPSS yılı o listede olmalı.
- Boş il listesi tüm Türkiye demektir; il adları büyük/küçük harf farkı gözetmeden eşleşir.
- Ehliyette üst sınıf kapsadığı sınıfları da sayar; tablo Karayolları Trafik Yönetmeliği 85. maddeden (`EHL`; örn. D → M, B, B1, D1, F; CE+D → DE de). Profilde tüm yeni sınıflar var (M, A1, A2, A, B1, B, BE, C1, C1E, C, CE, D1, D1E, D, DE, F, G). Meslek lisesi alanı, ilandaki "Alan: Dal" yazımıyla eşleşir.
- Belgede SRC1, SRC2'yi; SRC3, SRC4'ü kapsar (`BELGE`). Kadronun `s` değeri profildeki belge adıyla birebir aynı yazılmalı (örn. "SRC2 belgesi", "Psikoteknik belgesi").
- KPSS puan türü: kadroda `pt` (örn. "P48") varsa o tür, yoksa öğrenime göre ana tür (lise P94, önlisans P93, lisans P3). Lisans adayı ana puanı (`p`, `ky`) dışında alan/ÖABT puanlarını `pu: [{t:"P48", p:82, y:"2026"}]` listesine ekleyebilir ("Puanlarım"). Kadronun istediği tür profilde yoksa uygun sayılmaz.
- Kadroya özel yaş: `yasMin`, `yasMax` (yoksa 18 ve ilanın `yasMax`'ı). Boy-kilo: `kgFark` (kilo, boy-100'den en fazla bu kadar fazla), `kgAlt` (en fazla bu kadar eksik; boşsa `kgFark`). Alanlar yoksa kilo bakılmaz.
- Şartları işlenmemiş ilan (`islenmedi:true`) kesin "uyan" sayılmaz; otomatik okumaya göre "uygun görünüyor", "kontrol et" ya da "uymuyor" olur (aşağıda). Okunacak metin yoksa (kadro yok, detay eksik) "Şartlar henüz işlenmedi" notuyla, tercihlere uyuyorsa listelenir.

## Otomatik şart okuma
- `sartOku(kadro, genelMetin)` her açılışta, telefonda hesaplanır; sonuç dosyaya yazılmaz. Okuyucu iyileşince eski ilanlar da yeni kurala göre okunur.
- Kural: yalnızca açıkça okunan ve açıkça tutmayan şart adayı eler (farklı öğrenim, düşük puan, yanlış KPSS yılı, yaş/doğum tarihi dışı, tek cinsiyet, profildeki ehliyetlerin hiçbiri kapsamıyor...). Emin olunamayan her şey "kontrol et" olur ve listede kalır. Hiçbir zaman "uygun" demek için tahmin yapılmaz.
- "Uygun görünüyor" yalnızca öğrenim okunmuş ve okunan tüm şartlar tutuyorsa. Deneyim, yabancı dil, ek belge, ehliyetin alınma tarihi, bölüm listesi gibi karşılaştırılamayan şartlar "kontrol et" yapar.
- Yaşta referans tarihi önemli: son başvuru, ilk başvuru, sınav yılının 1 Ocak'ı gibi farklı tarihler okunur; doğum tarihi yazılmışsa o kullanılır. "Asker", "ilave", "KPSS ile başvuracaklar için" gibi koşullu cümlelerde yaş ve puan kesin kabul edilmez.
- "D veya DE sınıfı" gibi seçenekli ehliyet: listedekilerden birini kapsayan ehliyet yeter.
- PDF'ten gelen metinde satır sonunda bölünen cümleler birleştirilir.
- Okuyucu değişince önce canlı veri.json'daki tüm kadrolarla dene; örnek adaylarla "uymuyor" çıkan her gerekçeyi resmi metinle karşılaştır (yanlış eleme, yanlış "uygun"dan daha kötüdür).

## Bildirim kuralları
- Firebase yok: WorkManager ile günde bir kez veri.json kontrolü, yerel bildirim.
- Varsayılan kapalı. Kullanıcı açınca POST_NOTIFICATIONS izni iste.
- Günde en fazla 1 özet bildirim: “Sana uyan 2 yeni ilan var”. Uyan yoksa bildirim yok.
- Aynı ilan için tekrar bildirme. 22.00-09.00 arası gönderme.
- WorkManager zamanı kesin değildir; saat sözü verme.
- Arka plan işi WebView `localStorage`’ını okuyamaz. Bildirim açıkken uygulama adayları, görülen ilanları ve `veriUrl`'yi `BildirimPlugin.kaydet` ile "bildirim" tercih dosyasına yazar (aday kaydedilince ve uygulama arka plana geçince). Bildirim kapatılınca ya da "verilerimi sil" denince bu kopya ve `arka-kk.json` silinir.
- Nasıl çalışır: `BildirimIsi` 6 saatte bir uyanır (internet varken). Günde bir kez ve 09.00-22.00 arasında: veri.json'u indirir, eksik ilanları Kariyer Kapısı'ndan tamamlar (bir seferde en fazla 20, yalnız ilan numarası gider, kayıtlar `arka-kk.json`), `kariyerkapisi.js` + `eslestir.js`'i telefonun JavaScript motorunda (`androidx.javascriptengine`) çalıştırıp adayları eşleştirir. Uygulamayla birebir aynı kurallar.
- "Uyan" = kesin uyan ya da otomatik okumaya göre "uygun görünüyor" (kontrol et sayılmaz); açık ilan, herhangi bir adaya. Anahtar açıldığı andaki ilanlar bildirilmez; yalnız sonradan gelenler. Uygulamada açılmış ilan da bildirilmez.
- JavaScript motoru olmayan telefonda (çok eski WebView) anahtar hiç görünmez.
- `eslestir.js` ve `kariyerkapisi.js` içinde `toLocaleLowerCase/UpperCase`, `toLocaleDateString`, `Intl` kullanma: arka plan motorunda dil desteğine güvenilmez. Bunun yerine `kucuk`/`kc`/`bh`, `bugunStr`, `trGun`. Arka plan motoru katı kipte çalışır (tanımsız değişkene atama hata verir).
- Emülatörde deneme: uygulamanın WebView'ine devtools ile bağlan, `Capacitor.Plugins.Bildirim.kapat()` sonra `ac({adaylar:JSON.stringify(adaylar), gorulen:"[]", veriUrl:"<https adresi>", bildirilen:"[]"})`; iş hemen çalışır. Eksik ilanlı eski bir veri.json için GitHub'daki eski commit'in `raw.githubusercontent.com` adresi kullanılabilir. Sonra `adb logcat -s KPSS WM-WorkerWrapper`, `adb shell dumpsys notification`.

## İzinler
- Uygulama: INTERNET ve POST_NOTIFICATIONS (bildirim anahtarı açılınca istenir); destek açılırsa BILLING.
- `android:allowBackup="false"`: profil Google bulut yedeğine alınmaz.
- WorkManager kendi teknik izinlerini ekler: WAKE_LOCK, ACCESS_NETWORK_STATE, RECEIVE_BOOT_COMPLETED. Kullanılmayan FOREGROUND_SERVICE izni ve ön plan hizmeti manifestte `tools:node="remove"` ile çıkarıldı.
- Konum, rehber, dosya, AD_ID olmayacak.

## Yayın öncesi kontrol
- [ ] Uçak modunda açılıyor, kayıtlı veri uyarısı görünüyor
- [ ] Bozuk veri.json eski listeyi silmiyor
- [ ] Eksik alanlı ilan “Eksik bilgi” gösteriyor, kaldırılan ilan arşive düşüyor
- [ ] Açık ve gerçek ilanlar girildi, resmi kaynakla karşılaştırıldı
- [ ] ÖSYM tarihleri resmi takvimle karşılaştırıldı
- [ ] Gizlilik politikası internette yayında, Play “Veri güvenliği” formu dolduruldu (site adresi + `#gizlilik` sayfasında KVKK aydınlatma metni var; yayından önce bir hukukçuya okutulmalı)
- [ ] Uygulama için ayrı e-posta (Play’de herkese görünür; gelir açılırsa adres de görünür)
- [ ] Play’in güncel test ve AAB yükleme şartları Play Console’dan kontrol edildi
- [ ] Yeni kişisel geliştirici hesabı: en az 12 test kullanıcısı 14 gün kesintisiz kapalı testte (15-20 kişi bul)
- [ ] Mağaza açıklamasında kaynaklar ve "resmi kurumu temsil etmez" uyarısı var (uygulamada var)
