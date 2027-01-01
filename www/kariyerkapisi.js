// KPSS İlan Bul - Kariyer Kapısı ilanını uygulamanın ilan biçimine çevirir.
// İki yerde kullanılır: ilan robotu (robot/ilan-robotu.mjs) ve Android uygulaması
// (robotun alamadığı son tarih ve kadro bilgisini telefon tamamlar). İkisi aynı sonucu üretsin diye tek dosya.
(function (kok) {
  "use strict";
  const KAYNAK = "kariyerkapisi";
  const API = "https://api.kariyerkapisi.gov.tr/api/";
  const YOL = { ilan: "ilan/GetIlanPreviewPublic", kadro: "altilan/GetAltIlanInfoByIlanIdPublic" };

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
      const kucuk = k.toLocaleLowerCase("tr");
      if (["ve", "ile", "veya", "için"].includes(kucuk)) return kucuk;
      return kucuk.replace(/^([("'\-]*)(\p{L})/u, (_, a, h) => a + h.toLocaleUpperCase("tr"))
        .replace(/([-/])(\p{L})/gu, (_, a, h) => a + h.toLocaleUpperCase("tr")); // "Bakanlığı-Hazine"
    }).join(" ");
  }

  // "İSTANBUL / BAKIRKÖY" -> "İstanbul"; "TÜRKİYE GENELİ" -> tüm Türkiye (boş liste)
  function iller(liste) {
    const s = new Set();
    for (const k of liste || []) for (const p of String(k.il || "").split(",")) {
      const il = p.split("/")[0].trim();
      if (!il || /TÜRKİYE GENELİ|TÜM TÜRKİYE|GENEL MÜDÜRLÜK|YURT ?DIŞI/i.test(il)) continue;
      s.add(/BAKANLIK MERKEZ/i.test(il) ? "Ankara" : duzgun(il.toLocaleUpperCase("tr")));
    }
    return [...s];
  }

  function tur(kategori, baslik) {
    const b = String(baslik).toLocaleUpperCase("tr"), k = String(kategori).toLocaleLowerCase("tr");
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
    const kirp = tam.toLocaleLowerCase("tr").startsWith(kurum.toLocaleLowerCase("tr")) ? tam.slice(kurum.length).replace(/^[\s\-–:,]+/, "") : "";
    const baslik = kirp.length > 5 ? kirp.replace(/^\p{Ll}/u, h => h.toLocaleUpperCase("tr")) : tam;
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

  const KK = { KAYNAK, API, YOL, trTarih, trSaat, duzYazi, kisalt, duzgun, iller, tur, ilanYap };
  if (typeof module === "object" && module.exports) module.exports = KK; else kok.KK = KK;
})(typeof globalThis !== "undefined" ? globalThis : this);
