// KPSS İlan Bul - Kariyer Kapısı ilanını uygulamanın ilan biçimine çevirir.
// İki yerde kullanılır: ilan robotu (robot/ilan-robotu.mjs) ve Android uygulaması
// (robotun alamadığı son tarih ve kadro bilgisini telefon tamamlar). İkisi aynı sonucu üretsin diye tek dosya.
(function (kok) {
  "use strict";
  const KAYNAK = "kariyerkapisi";
  const API = "https://api.kariyerkapisi.gov.tr/api/";
  const YOL = { ilan: "ilan/GetIlanPreviewPublic", kadro: "altilan/GetAltIlanInfoByIlanIdPublic" };

  // Türkçe büyük/küçük harf (I/ı, İ/i). Intl'e bağlı değil: telefonun arka plan JavaScript motorunda da aynı sonucu verir
  const kc = t => String(t).replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
  const bh = t => String(t).replace(/i/g, "İ").replace(/ı/g, "I").toUpperCase();
  const trTarih = t => String(t).slice(0, 10).split("-").reverse().join(".");
  const trSaat = t => (String(t).slice(11, 16) || "").replace(":", ".");

  // Kariyer Kapısı metinleri BBCode ile gelir: düz yazıya çevir
  function duzYazi(t) {
    return String(t || "")
      .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, (_, u, y) => y.trim() && y.trim() !== u ? `${y.trim()} (${u})` : u)
      .replace(/\[\*\]/g, "\n• ")
      .replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, "")
      .replace(/&nbsp;|\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n").trim();
  }
  const kisalt = (t, n) => t.length > n ? t.slice(0, t.lastIndexOf(" ", n) > n * 0.8 ? t.lastIndexOf(" ", n) : n).trim() + " … (devamı resmi ilanda)" : t;

  // BÜYÜK HARFLİ yazıyı "Baş Harfleri Büyük" yapar; kısaltmalar ve parantez içi olduğu gibi kalır
  const KISA = new Set(["KPSS", "ÖSYM", "DHMİ", "TİKA", "GEKA", "İKA", "ARFF", "TCDD", "SGK", "MSB", "TRT", "PTT", "AFAD", "YÖK", "TBMM", "BOTAŞ", "TÜİK", "TÜBİTAK", "ÇAYKUR", "TMO", "DSİ", "KGM", "MTA", "SPK", "BDDK", "EPDK", "RTÜK", "SHGM", "ODTÜ", "İTÜ", "İŞKUR", "AŞ", "A.Ş.", "T.C.", "TC", "EGM", "MEB", "TSK", "PMYO"]);
  function duzgun(t) {
    t = String(t || "").replace(/\s+/g, " ").trim();
    if (/[a-zçğıöşü]/.test(t)) return t; // zaten küçük harf içeriyorsa dokunma
    let parantez = 0;
    return t.split(" ").map(k => {
      const ac = parantez > 0 || k.startsWith("(");
      parantez += (k.match(/\(/g) || []).length - (k.match(/\)/g) || []).length;
      const sade = k.replace(/[()\-,.;:/"']/g, "");
      if (ac || KISA.has(sade) || KISA.has(k) || /\d/.test(k) || /^[IVX]+$/.test(sade)) return k;
      const kucuk = kc(k);
      if (["ve", "ile", "veya", "için"].includes(kucuk)) return kucuk;
      return kucuk.replace(/^([("'\-]*)(\p{L})/u, (_, a, h) => a + bh(h))
        .replace(/([-/])(\p{L})/gu, (_, a, h) => a + bh(h)); // "Bakanlığı-Hazine"
    }).join(" ");
  }

  // "İSTANBUL / BAKIRKÖY" -> "İstanbul"; "TÜRKİYE GENELİ" -> tüm Türkiye (boş liste)
  function iller(liste) {
    const s = new Set();
    for (const k of liste || []) for (const p of String(k.il || "").split(",")) {
      const il = p.split("/")[0].trim();
      if (!il || /TÜRKİYE GENELİ|TÜM TÜRKİYE|GENEL MÜDÜRLÜK|YURT ?DIŞI/i.test(il)) continue;
      s.add(/BAKANLIK MERKEZ/i.test(il) ? "Ankara" : duzgun(bh(il)));
    }
    return [...s];
  }

  function tur(kategori, baslik) {
    const b = bh(baslik), k = kc(kategori);
    if (b.includes("SÖZLEŞMELİ")) return "Sözleşmeli";
    if (/İŞÇİ|İŞCİ/.test(b)) return "İşçi";
    const ilk = k.split(",")[0];
    if (ilk.includes("sözleşmeli")) return "Sözleşmeli";
    if (ilk.includes("işçi") || ilk.includes("işci")) return "İşçi";
    return "Memur";
  }

  // rss: {guid, link, baslik: "KURUM - BAŞLIK", kategori}; d: ilan servisi cevabı; alt: kadro servisi cevabı;
  // bugun: "yyyy-mm-dd" (Türkiye saatiyle)
  function ilanYap(rss, d, alt, bugun) {
    const kurumHam = d.kurumAdi || rss.baslik.split(" - ")[0];
    const basHam = (d.ilanBaslik || rss.baslik).replace(new RegExp("^" + kurumHam.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*-\\s*", "i"), "");
    const metin = duzYazi(d.ilanMetni);
    const pdf = [d.ilanMetni, ...(alt || []).map(a => a.ilanMetni)].join(" ").match(/https:\/\/[^\s\]\[)"']+\.pdf/i)?.[0] || "";
    // Kadro metinleri çoğu zaman aynı "GENEL ŞARTLAR" satırlarıyla başlar. "ÖZEL ŞART" başlığından
    // önceki satırlardan her kadroda aynı olanlar ilana bir kez yazılır, kadroda yalnızca farklı olanlar kalır
    const metinler = (alt || []).map(a => {
      const ham = duzYazi(a.ilanMetni), oz = ham.search(/ÖZEL ŞART/); // büyük harfli başlık
      return oz > 0 ? { genel: ham.slice(0, oz).split("\n"), ozel: ham.slice(oz).trim() } : { genel: [], ozel: ham };
    });
    const ortak = metinler.length > 1 && metinler.every(m => m.genel.length)
      ? metinler[0].genel.filter(s => s.trim() && metinler.every(m => m.genel.includes(s))) : [];
    const ortakGenel = ortak.join("\n").replace(/[\s\d.\-)]+$/, "").trim();
    const pozisyonlar = (alt || []).map((a, n) => {
      const q = { ad: duzgun(a.ilanBaslik || a.unvan || "Kadro"), d: "", p: 0, b: [], n: (a.kontenjanList || []).reduce((t, k) => t + (+k.kontenjan || 0), 0) || undefined };
      const il = iller(a.kontenjanList);
      if (il.length) q.il = il;
      const m = metinler[n], kendi = m.genel.filter(s => !ortak.includes(s)).join("\n").replace(/[\s\d.\-)]+$/, "").trim();
      const ek = kisalt([kendi, m.ozel].filter(Boolean).join("\n\n").replace(/\n{3,}/g, "\n\n"), metinler.length > 1 ? 2000 : 3000);
      if (ek) q.ek = ek;
      return q;
    });
    const kisi = pozisyonlar.reduce((t, q) => t + (q.n || 0), 0);
    const paragraf = (t, n) => kisalt(t, n).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const paragraflar = paragraf(metin, 3000), genelP = paragraf(ortakGenel, 2500);
    const basvuru = [
      d.basTarih && "Başvuru başlangıcı: " + trTarih(d.basTarih) + (trSaat(d.basTarih) && trSaat(d.basTarih) !== "00.00" ? " saat " + trSaat(d.basTarih) : ""),
      "Son başvuru: " + trTarih(d.bitTarih) + (trSaat(d.bitTarih) ? " saat " + trSaat(d.bitTarih) : ""),
      d.basvuruLinki && "Başvuru adresi: " + d.basvuruLinki,
      !d.basvuruLinki && d.eDevletServisURL && "Başvuru e-Devlet üzerinden: " + d.eDevletServisURL,
    ].filter(Boolean);
    // Başlık kurum adıyla başlıyorsa tekrar etmesin: "Devlet Tiyatroları Genel Müdürlüğü 4/B ..." -> "4/B ..."
    const kurum = duzgun(kurumHam), tam = duzgun(basHam);
    const kirp = kc(tam).startsWith(kc(kurum)) ? tam.slice(kurum.length).replace(/^[\s\-–:,]+/, "") : "";
    const baslik = kirp.length > 5 ? kirp.replace(/^\p{Ll}/u, h => bh(h)) : tam;
    const ilan = {
      id: "kk-" + rss.guid.slice(0, 8),
      kurum,
      baslik,
      tur: tur(rss.kategori || d.ilanTuru || "", basHam),
      son: d.bitTarih.slice(0, 10),
      link: rss.link,
      il: [...new Set(pozisyonlar.flatMap(q => q.il || []))],
      ozet: `Kariyer Kapısı ilanı. Son başvuru ${trTarih(d.bitTarih)}${trSaat(d.bitTarih) ? " saat " + trSaat(d.bitTarih) : ""}.` +
        (pozisyonlar.length ? ` ${pozisyonlar.length} kadro${kisi ? ", toplam " + kisi + " kişi" : ""}.` : " Kadro bilgisi resmi ilanda."),
      detay: [["Başvuru", basvuru], ...(paragraflar.length ? [["İlan metni (Kariyer Kapısı)", paragraflar]] : []),
        ...(genelP.length ? [["Tüm kadrolar için genel şartlar", genelP]] : [])],
      pozisyonlar,
      islenmedi: true,
      source_type: KAYNAK,
      guid: rss.guid,
      kontrol: trTarih(bugun),
      kontrolGun: bugun,
    };
    if (d.ilN_NO) ilan.ilanNo = d.ilN_NO;
    if (pdf) ilan.pdf = pdf;
    return ilan;
  }

  // ---- Otomatik şart okuma ----
  // Kadronun resmi şart metninden öğrenim, KPSS, yaş, cinsiyet, ehliyet, belge ve bölüm şartını okur.
  // Emin olunamayan şart boş bırakılır; uygulama yalnızca açıkça okunan şarta göre ilanı eler.
  const kucuk = t => kc(t || "");
  const SAYI = { on: 10, yirmi: 20, otuz: 30, kırk: 40, elli: 50, altmış: 60, yetmiş: 70, seksen: 80, doksan: 90, yüz: 100 };
  const BIRLER = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9 };
  const SAYI_RE = "(\\d{2,3}(?:[.,]\\d{1,3})?|(?:elli|altmış|yetmiş|seksen|doksan|yüz)(?:\\s+(?:bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz)(?![a-zçğıöşü]))?)";
  const sayi = t => /\d/.test(t) ? +t.replace(",", ".") : t.split(/\s+/).reduce((s, k) => s + (SAYI[k] || BIRLER[k] || 0), 0);
  const tekil = a => { const s = [...new Set(a)]; return s.length === 1 ? s[0] : undefined; };
  // Cümlelere böl: satır, noktalı virgül ve cümle sonu
  // PDF'ten gelen metinde cümle satır sonunda bölünür: küçük harfle süren satırı öncekine ekle ("a)", "b." gibi madde başları hariç)
  const birlestir = t => String(t || "").replace(/([^.;:\n])[ \t]*\n[ \t]*(?=[a-zçğıöşü])(?![a-zçğıöşü][).])/g, "$1 ");
  const cumleler = t => kucuk(birlestir(t)).split(/\n|;|\.\s+(?=[-•(a-zçğıöşü0-9])/).map(s => s.trim()).filter(Boolean);
  // Bir şart cümlesini "…olmak" sınırlarından parçalara böl; "olmamak/bulunmamak" içeren parça yasaktır, şart değil
  const parcalar = t => cumleler(t).flatMap(s => s.split(/\bolmak\b|\bolması\b/)).map(s => s.trim()).filter(s => s && !/olmamak|bulunmamak|mezun olmayan/.test(s));
  const GECERLI_PT = t => (t >= 1 && t <= 48) || t === 93 || t === 94 || t === 121;
  const puanTurleri = s => [...s.matchAll(/(?:kpss\s*[-/(]?\s*|(?:^|[\s(,/-]))p\s?-?\s?(\d{1,3})(?![\d])/g)].map(m => +m[1]).filter(GECERLI_PT).map(n => "P" + n);
  const enAzPuan = s => {
    if (/yds|yabancı dil|yüzde|%/.test(s)) return [];
    const r = [];
    for (const re of [
      new RegExp("(?:en az|asgari|minimum|en düşük|taban puanı?)\\s*:?\\s*\\(?\\s*" + SAYI_RE, "g"),
      new RegExp(SAYI_RE + "\\s*(?:\\([^)]{0,25}\\)\\s*)?(?:puan\\s*)?ve\\s*(?:daha\\s*)?(?:üzeri|üzerinde|yukarı|fazla)", "g"),
      new RegExp(SAYI_RE + "\\s*(?:\\([^)]{0,25}\\)\\s*)?puandan\\s*(?:az|aşağı|düşük)\\s*olmamak", "g"),
    ]) for (const m of s.matchAll(re)) { const n = sayi(m[1]); if (n >= 40 && n <= 100) r.push(n); }
    return r;
  };
  const yillar = s => [...s.matchAll(/(?<![\d./])(20[1-3]\d)(?![\d./])/g)].map(m => +m[1]);
  const KPSS_C = /kpss|kamu personel(?:i)? seçme/;
  const KPSS_YOK = /kpss[^.;\n]{0,40}(?:aranmaksızın|aranmadan|aranmayacak|aranmaz|şartı yok)/;
  // Yalnız bir başvuru yoluna ait şart: "KPSS puanı ile başvuracak adaylar için", "iş tecrübesi ile başvuru yapacaklar için"
  const KOSUL = /ile başvur|başvuru yapacak|başvuracak|başvuranlar için/;

  function kpssOku(metin) {
    const c = cumleler(metin).filter(s => KPSS_C.test(s));
    if (!c.length) return null;
    if (c.some(s => KPSS_YOK.test(s)) && !c.some(s => !KPSS_YOK.test(s) && /puan türü|en az|asgari|ve üzeri/.test(s))) return { yok: true };
    let p = [...new Set(c.flatMap(enAzPuan))];
    // "tüm pozisyonlar için ilgili puan türünden en az 60 puan" gibi KPSS kelimesi geçmeyen taban puan cümlesi
    if (!p.length) p = [...new Set(cumleler(metin).filter(s => /puan türü/.test(s) && !KPSS_C.test(s) && !KOSUL.test(s)).flatMap(enAzPuan))];
    return { pt: [...new Set(c.flatMap(puanTurleri))], p, yil: [...new Set(c.flatMap(yillar))], secmeli: c.some(s => KOSUL.test(s)) };
  }

  const AY = { ocak: 1, şubat: 2, mart: 3, nisan: 4, mayıs: 5, haziran: 6, temmuz: 7, ağustos: 8, eylül: 9, ekim: 10, kasım: 11, aralık: 12 };
  const iki = n => String(n).padStart(2, "0");
  // "08.01.1997 ve sonraki tarihlerde doğmuş", "13 Ocak 2002 ve öncesi doğumlu" -> doğum tarihi sınırı
  const DOGUM = /(\d{1,2})[./ ]+(\d{1,2}|ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)[./ ]+(\d{4})\s*(?:tarih\S*\s*)?(?:ve|veya)\s*(?:bu tarihten\s*)?(?:daha\s*)?(sonra|önce)\S*\s*(?:tarihlerde\s*)?doğ/;
  const YAS_S = "(\\d{2}|(?:yirmi|otuz|kırk|elli)(?:\\s+(?:bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz))?)\\s*(?:\\([^)]{0,20}\\)\\s*)?";
  function yasOku(metin) {
    const mx = [], mn = [], ref = new Set(), sonra = [], once_ = [];
    for (const s of cumleler(metin)) {
      if (!/yaş|doğ/.test(s)) continue;
      if (/yaş/.test(s) && (/asker|hariç|eklen|ilave|uzatıl/.test(s) || KOSUL.test(s))) return { belirsiz: true };
      const d = s.match(DOGUM);
      if (d) (d[4] === "sonra" ? sonra : once_).push(d[3] + "-" + iki(AY[d[2]] || d[2]) + "-" + iki(d[1]));
      if (!/yaş/.test(s)) continue;
      const y = YAS_S, once = mx.length + mn.length, n = m => /\d/.test(m[1]) ? +m[1] : sayi(m[1]);
      for (const m of s.matchAll(new RegExp(y + "yaşını\\s*(?:doldurmamış|bitirmemiş|tamamlamamış|ikmal etmemiş)", "g"))) mx.push(n(m) - 1);
      for (const m of s.matchAll(new RegExp(y + "yaşını\\s*(?:doldurmuş|bitirmiş|tamamlamış|ikmal etmiş)\\s*olmamak", "g"))) mx.push(n(m) - 1);
      // "30 yaşından gün almamış": kurumlar bunu farklı yorumlayabiliyor; yanlış elememek için geniş olanı alınır
      for (const m of s.matchAll(new RegExp(y + "yaşından\\s*gün\\s*almamış", "g"))) mx.push(n(m));
      for (const m of s.matchAll(new RegExp(y + "yaşından\\s*(?:büyük|fazla)\\s*olmamak", "g"))) mx.push(n(m));
      for (const m of s.matchAll(new RegExp(y + "yaşını\\s*(?:doldurmuş|bitirmiş|tamamlamış|ikmal etmiş)(?!\\s*olmamak)", "g"))) mn.push(n(m));
      // Yaş hangi güne göre: son başvuru, ilk başvuru, başvuru süresi içinde belirsiz bir gün ya da başka bir tarih (ör. sınav yılının 1 Ocak'ı)
      if (mx.length + mn.length > once) ref.add(/son başvuru|son müracaat|başvuru(?:nun)? son gün|başvuru bitim/.test(s) ? "son" : /ilk başvuru|başvuru başlangıç|ilan tarihi|yayım/.test(s) ? "ilk" : /başvuru tarihi|müracaat tarihi/.test(s) ? "bas" : "diger");
    }
    return { yasMax: tekil(mx), yasMin: tekil(mn), cok: new Set(mx).size > 1, ref: ref.size === 1 ? [...ref][0] : "diger", dogSonra: tekil(sonra), dogOnce: tekil(once_) };
  }

  const DUZEY = { lise: "lise", onlisans: "onlisans", lisans: "lisans" };
  const PT_DUZEY = t => t === "P94" ? "lise" : t === "P93" ? "onlisans" : t ? "lisans" : "";
  function ogrenimOku(metin) {
    const d = new Set(); let enaz = false, temel = false; const birimler = [];
    for (const p of parcalar(metin)) {
      if (!/mezun|eğitimi veren|öğrenim dalı|öğrenim durumu/.test(p)) continue;
      birimler.push(p);
      const sade = p.replace(/ön ?lisans|yüksek ?lisans|lisans ?üstü/g, m => m.startsWith("ön") ? " ÖNL " : " ");
      if (/ÖNL|meslek yüksek ?okul|iki yıllık|2 yıllık/.test(sade)) d.add(DUZEY.onlisans);
      if (/lisans|fakülte|dört yıllık|4 yıllık|mühendisliği/.test(sade)) d.add(DUZEY.lisans);
      if (/lise|ortaöğretim|orta öğretim/.test(sade)) d.add(DUZEY.lise);
      if (/ilköğretim|ilkokul|ortaokul|sekiz yıllık|8 yıllık/.test(sade)) temel = true;
      if (/en az (?:lise|ortaöğretim|orta öğretim|ön ?lisans)/.test(p)) enaz = true;
    }
    return { d: !enaz && !temel && d.size === 1 ? [...d][0] : "", birimler, coklu: d.size > 1 || enaz || temel };
  }

  // "yok": bölüm şartı yok (ör. "Lise ve dengi okul mezunu olmak"); "her": herhangi bir bölüm; "ozel": belirli bölümler
  function bolumOku(birimler) {
    if (!birimler.length) return "";
    if (birimler.some(b => /^(?:veya|ya da)\b/.test(b.replace(/^[^a-zçğıöşü]+/, "")))) return "ozel";
    const sade = b => b.replace(/\([^)]*\)/g, " ").replace(/^[\s\-•*]*(?:[a-zçğıöşü0-9]{1,2}[.)-]\s*)?/, "").replace(/[,.:]/g, " ").replace(/\s+/g, " ").trim();
    if (birimler.some(b => /herhangi bir (?:ön ?lisans |önlisans |lisans |ortaöğretim |lise |yükseköğretim |eğitim )?(?:program|bölüm|alan|dal|okul|kurum|fakülte|yükseköğretim)/.test(b))) return "her";
    if (birimler.every(b => /^(?:en az )?(?:lise|ortaöğretim|orta öğretim)(?: kurumları(?:ndan)?)?(?: ve(?:ya)? dengi)?(?: okul(?:u|lar(?:ı|dan)?|dan)?)?(?: kurumları(?:ndan)?)? (?:mezunu|mezun)$/.test(sade(b)))) return "yok";
    return "ozel";
  }

  const EHL_S = "a1|a2|b1|be|c1e|c1|ce|d1e|d1|de|a|b|c|d|f|g|m";
  // "D veya DE sınıfı", "(B) sınıfı", "C ve D sınıfı" gibi; sınıf listesi tek parça yakalanır
  const EHL_RE = new RegExp("(?:^|[^a-zçğıöşü0-9])\\(?\\s*((?:" + EHL_S + ")(?:\\s*(?:,|/|veya|ya da|yahut|ve)\\s*(?:" + EHL_S + "))*)\\s*\\)?\\s*sınıf[a-zçğıöşü]*(?:[^.;\\n]|\\.(?=\\d)){0,60}?(?:sürücü|ehliyet)", "g");
  // YDS seviyeleri: A 90+, B 80+, C 70+, D 60+, E 50+
  const SEVIYE = { a: 90, b: 80, c: 70, d: 60, e: 50 };
  function sartOku(q, genel) {
    const ek = String(q.ek || ""), ad = kucuk(q.ad), k = kpssOku(ek), g = kpssOku(genel || "");
    const o = {}, og = ogrenimOku(ek), ANA = { lise: "P94", onlisans: "P93", lisans: "P3" };
    // KPSS: kadro metninde yazan önce; yazmayan bilgi ilanın genel metninden
    if (k?.yok || (!k && g?.yok)) o.kpss = false;
    else if (k || g) {
      o.kpss = true;
      let pt = k?.pt.length ? k.pt : g?.pt || [];
      // Genel metin her öğrenim için ayrı tür sayar ("lisans için P3, önlisans için P93"): kadronun öğrenimine uyanı al.
      // Lisansta birden çok alan puanı sayıyorsa hangisinin bu kadroya ait olduğu bilinemez
      if (!k?.pt.length && pt.length > 1) pt = og.d && pt.every(t => Object.values(ANA).includes(t)) && pt.includes(ANA[og.d]) ? [ANA[og.d]] : [];
      o.pt = pt;
      const p = tekil(k?.p || []) || (!k?.p.length ? tekil(g?.p || []) : undefined); if (p) o.p = p;
      const yil = k?.yil.length ? k.yil : g?.yil || []; if (yil.length) o.yil = [...yil].sort();
    }
    // Öğrenim: metinde tek düzey yazıyorsa o (puan türü ona uymuyorsa tür kullanılmaz);
    // yazmıyorsa tek düzeyli puan türünden (P94 lise, P93 önlisans, diğerleri lisans)
    const ptD = [...new Set((o.pt || []).map(PT_DUZEY))];
    if (og.d) { o.d = og.d; if (o.pt) o.pt = o.pt.filter(t => PT_DUZEY(t) === og.d); }
    else if (!og.coklu && ptD.length === 1) o.d = ptD[0];
    // Metinde öğrenim yoksa kadro adından: "Mühendis (LİSANS-ERKEK)", "Teknisyen (ORTAÖĞRETİM)"
    if (!o.d && !og.coklu && !ptD.length) {
      const a = ad.replace(/ön ?lisans/g, " ÖNL "), l = [/ÖNL/.test(a) && "onlisans", /(?:^|[^a-zçğıöşü])lisans/.test(a) && "lisans", /ortaöğretim|(?:^|[^a-zçğıöşü])lise(?![a-zçğıöşü])/.test(a) && "lise"].filter(Boolean);
      if (l.length === 1) o.d = l[0];
    }
    // KPSS isteniyor ama tür yazılmamışsa lise ve önlisansta tür belli (P94, P93); lisansta alan puanı olabilir
    if (o.kpss && !o.pt.length && (o.d === "lise" || o.d === "onlisans")) o.pt = [ANA[o.d]];
    if (o.kpss && (k || g).secmeli) o.kpssSecmeli = 1;
    o.bolum = bolumOku(og.birimler);
    // Yaş: kadro metninde yoksa genel metin
    let y = yasOku(ek); if (y.yasMax == null && y.yasMin == null && !y.dogSonra && !y.dogOnce && !y.belirsiz && !y.cok) y = yasOku(genel || "");
    if (!y.belirsiz) {
      if (y.yasMax) o.yasMax = y.yasMax; if (y.yasMin > 18) o.yasMin = y.yasMin;
      if (o.yasMax || o.yasMin) o.yasRef = y.ref;
      if (y.dogSonra) o.dogSonra = y.dogSonra; if (y.dogOnce) o.dogOnce = y.dogOnce;
    }
    // Cinsiyet: kadro adında "- Kadın" / "(Erkek)" ya da metinde "erkek olmak"
    const cad = [...new Set([...ad.matchAll(/(?:^|[^a-zçğıöşü])(kadın|erkek)(?![a-zçğıöşü])/g)].map(m => m[1]))];
    const cmt = [...new Set([...kucuk(ek).matchAll(/(?:sadece|yalnızca|yalnız)\s+(kadın|erkek)|(kadın|erkek)\s+olmak/g)].map(m => m[1] || m[2]))];
    const c = cad.length ? tekil(cad) : tekil(cmt); if (c) o.c = c === "kadın" ? "K" : "E";
    const tk = kucuk(ek);
    // Ehliyet: tek ifade varsa okunur. "veya" ile sayılanlardan biri yeter, "ve" ile sayılanların hepsi gerekir
    const eh = [...new Set([...tk.matchAll(EHL_RE)].map(m => m[1]))];
    if (eh.length === 1) {
      const l = eh[0].toUpperCase().split(/\s*(?:,|\/|VEYA|YA DA|YAHUT|VE)\s*/).filter(Boolean);
      if (l.length === 1) o.e = l[0]; else if (/ ve /.test(eh[0]) && !/veya|ya da|yahut|\//.test(eh[0])) o.eHep = l; else if (!/ ve /.test(eh[0])) o.eVeya = l;
    } else if (eh.length > 1) o.eCok = 1;
    // "en az üç yıllık D sınıfı", "01.01.2023 öncesinde alınmış": belgenin ne zamandır olduğu profilde yok
    if (eh.length && cumleler(ek).some(s => /sürücü|ehliyet/.test(s) && /yıllık|yıl önce|yıldır|öncesinde alınmış|önce alınmış/.test(s))) o.eSure = 1;
    const belge = new Set();
    for (const m of tk.matchAll(/src\s*-?\s*([1-5])/g)) belge.add("SRC" + m[1] + " belgesi");
    if (/psikoteknik/.test(tk)) belge.add("Psikoteknik belgesi");
    if (/(?:özel güvenlik|silahlı|silahsız)[^.;\n]{0,50}(?:kimlik kart|görevlisi kart|kimlik belge)/.test(tk)) belge.add("Silahlı güvenlik kimliği");
    if (belge.size) o.belge = [...belge];
    const dy = cumleler(ek).filter(s => !KOSUL.test(s)).flatMap(s => [...s.matchAll(/en az\s*(?:fiil[eiî]n\s*)?(\d{1,2}|bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on)\s*(?:\([^)]{0,15}\)\s*)?yıl(?:lık)?[^.;\n]{0,90}?(?:deneyim|tecrübe|çalış|hizmet)/g)].map(m => /\d/.test(m[1]) ? +m[1] : BIRLER[m[1]] || SAYI[m[1]]));
    if (tekil(dy)) o.dy = tekil(dy);
    if (/örgün[^.;\n]{0,60}(?:öğrenci|kayıt)[^.;\n]{0,60}(?:olmamak|bulunmamak)|kayıtlı öğrenci olmamak/.test(tk)) o.ao = 1;
    const boy = [...tk.matchAll(/boy(?:u|unun| uzunluğu(?:nun)?)?[^.;\n]{0,30}?(1[4-9]\d)\s*(?:cm|santim)/g)].map(m => +m[1]);
    if (tekil(boy)) o.boy = tekil(boy);
    if (/boy[^.;\n]{0,80}kilo/.test(tk)) o.kilo = 1;
    // Okunup karşılaştırılamayan ama mutlaka bakılması gereken şartlar: deneyim, yabancı dil, başka belge
    const cs = cumleler(ek);
    if (!o.dy && cs.some(s => /(?:tecrübe|deneyim)[a-zçğıöşü]*\s*(?:sahibi|sahip|olduğunu|belge)|çalıştığını belgele|çalışmış olmak|hizmet dökümü/.test(s) && !KOSUL.test(s))) o.tecrube = 1;
    const dil = cs.filter(s => /\byds\b|yabancı dil (?:bilgisi|sınav)|yökdil/.test(s) && !/kabul edil(?:me|mi)|tercihen|ek puan|öncelik/.test(s) && !KOSUL.test(s));
    if (dil.length) {
      const n = dil.flatMap(s => [...s.matchAll(/(?:en az|asgari)\s*\(?\s*(\d{2,3})/g)].map(m => +m[1]).concat([...s.matchAll(/\(?\s*([abcde])\s*\)?\s*(?:düzey|seviye)/g)].map(m => SEVIYE[m[1]])));
      o.yds = tekil(n.filter(x => x >= 40 && x <= 100)) || 1;
    }
    if (cs.some(s => /(?:belge|sertifika|ustalık|kalfalık|kart|lisans|brövesi|ruhsat)[’'a-zçğıöşü]*\s+(?:sahip|almış)/.test(s) && !/sürücü|src|psikoteknik|güvenlik|denklik|sağlık|diploma|\byds\b|yabancı dil|mezun|hizmet dökümü|kpss/.test(s))) o.belgeDiger = 1;
    return o;
  }
  // Başvuru başlangıç günü ("Başvuru başlangıcı: 21.12.2026 saat 00.01"); yoksa boş
  const basTarih = i => { const m = [].concat(...(i.detay || []).filter(d => d[0] === "Başvuru").map(d => d[1])).join(" ").match(/başlangıcı: (\d\d)\.(\d\d)\.(\d{4})/); return m ? m[3] + "-" + m[2] + "-" + m[1] : ""; };
  // İlanın kadrolardan bağımsız genel metni (başvuru tarihleri hariç)
  const genelMetin = i => (i.detay || []).filter(d => d[0] !== "Başvuru").map(d => [].concat(d[1]).join("\n")).join("\n");

  const KK = { KAYNAK, API, YOL, trTarih, trSaat, duzYazi, kisalt, duzgun, iller, tur, ilanYap, sartOku, genelMetin, basTarih };
  if (typeof module === "object" && module.exports) module.exports = KK; else kok.KK = KK;
})(typeof globalThis !== "undefined" ? globalThis : this);
