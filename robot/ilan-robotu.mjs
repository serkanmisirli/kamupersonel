// KPSS İlan Bul - ilan robotu
// Kariyer Kapısı'nın resmi RSS akışından güncel kamu ilanlarını okur, her yeni ilanın
// son başvuru tarihini, kadrolarını ve resmi şart metnini herkese açık ilan servisinden alır
// ve www/veri.json dosyasına "şartları işlenmedi" olarak yazar.
// Elle eklenen ilanlara ve şartları işlenmiş (islenmedi alanı olmayan) ilanlara dokunmaz.
// Kullanım: node robot/ilan-robotu.mjs [girdi.json] [cikti.json]
import fs from "node:fs";
import dns from "node:dns/promises";

const GIRDI = process.argv[2] || "www/veri.json";
const CIKTI = process.argv[3] || GIRDI;
const RSS = "https://kariyerkapisi.gov.tr/RSS";
const API = "https://api.kariyerkapisi.gov.tr/api/";
const UA = "Mozilla/5.0 (compatible; ilan-robotu/1.0)";
const KAYNAK = "kariyerkapisi";
const SAKLA_GUN = 30; // son başvurudan bu kadar gün sonra robot ilanı dosyadan çıkar
const EN_FAZLA_YENI = 80; // bir çalışmada en fazla bu kadar ilanın ayrıntısı istenir

// KPSS ile ilgisi olmayan ilan türleri alınmaz (akademik kadrolar ALES ile alınır)
const ALINMAZ = ["Öğretim Üyesi", "Öğretim Görevlisi", "Araştırma Görevlisi", "Askeri Personel İlanları",
  "Yurt Dışı Eğitim İlanları", "Belge Başvurusu İlanları", "Görevde Yükselme ve Unvan Değişikliği İlanları",
  "Yeterlik Sınavı İlanları"];

const bekle = ms => new Promise(r => setTimeout(r, ms));
const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const gunEkle = (t, n) => new Date(Date.parse(t) + n * 864e5).toISOString().slice(0, 10);
const trTarih = t => t.slice(0, 10).split("-").reverse().join(".");
const trSaat = t => (t.slice(11, 16) || "").replace(":", ".");

async function getir(url, secenek = {}) {
  for (let deneme = 1; ; deneme++) {
    try {
      const r = await fetch(url, { ...secenek, headers: { "User-Agent": UA, ...secenek.headers }, signal: AbortSignal.timeout(30000) });
      if (r.status >= 500) throw new Error("sunucu hatası " + r.status);
      return r;
    } catch (e) {
      if (deneme >= 3) {
        const h = new Error(url + " okunamadı: " + e.message + " (" + (e.cause?.code || e.cause?.message || e.name) + ")");
        h.ag = e.name !== "HTTPHatasi"; // bağlantı kurulamadı
        throw h;
      }
      await bekle(deneme * 5000);
    }
  }
}

// İlan servisi bazı ağlardan (ör. yurt dışındaki GitHub sunucuları) açılmayabilir. O zaman bu çalışmada
// bir daha denenmez; servis "undefined" döner ve yeni ilanlar yalnızca RSS bilgisiyle eklenir.
let servisYok = "";
async function servis(yol, guid) {
  if (servisYok) return undefined;
  let r;
  try {
    r = await getir(API + yol, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ilanGuid: guid }) });
  } catch (e) {
    if (!e.ag) throw e;
    const ip = await dns.lookup(new URL(API).hostname).then(a => a.address, x => x.code);
    servisYok = e.message + ", adres: " + ip;
    return undefined;
  }
  await bekle(500);
  if (r.status === 204 || r.status === 404) return null; // ilan kaldırılmış
  if (!r.ok) throw new Error(yol + " cevabı " + r.status);
  return r.json();
}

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
  const b = baslik.toLocaleUpperCase("tr"), k = kategori.toLocaleLowerCase("tr");
  if (b.includes("SÖZLEŞMELİ")) return "Sözleşmeli";
  if (/İŞÇİ|İŞCİ/.test(b)) return "İşçi";
  const ilk = k.split(",")[0];
  if (ilk.includes("sözleşmeli")) return "Sözleşmeli";
  if (ilk.includes("işçi") || ilk.includes("işci")) return "İşçi";
  return "Memur";
}

// Servis açılmazsa: RSS'teki kurum, başlık, tür ve linkle eksik ilan (servis açılınca tamamlanır)
function rssIlan(s) {
  const [kurumHam, ...kalan] = s.baslik.split(" - ");
  const baslik = duzgun(kalan.join(" - ") || s.baslik), yayin = s.tarih ? new Date(s.tarih) : null;
  return {
    id: "kk-" + s.guid.slice(0, 8), kurum: duzgun(kurumHam), baslik, tur: tur(s.kategori, baslik), son: "", link: s.link, il: [],
    ozet: "Kariyer Kapısı ilanı" + (yayin && !isNaN(yayin) ? ", " + trTarih(yayin.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" })) + " tarihinde yayınlandı" : "") +
      ". Son başvuru tarihi ve kadrolar için resmi ilana bak.",
    pozisyonlar: [], islenmedi: true, detayEksik: true, source_type: KAYNAK, guid: s.guid, kontrol: trTarih(bugun), kontrolGun: bugun,
  };
}

function rssOku(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
    const al = t => (m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1]?.trim() || "";
    const link = al("link").replace(/&amp;/g, "&");
    let guid = "";
    try { guid = new URL(link).searchParams.get("i") || ""; } catch { }
    return { link, guid, kategori: al("category").replace(/&amp;/g, "&"), baslik: al("title").replace(/&amp;/g, "&"), tarih: al("pubDate") };
  }).filter(i => /^[0-9a-f-]{36}$/i.test(i.guid) && /^https:\/\/kariyerkapisi\.gov\.tr\//.test(i.link));
}

function ilanYap(rss, d, alt) {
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

async function main() {
  const veri = JSON.parse(fs.readFileSync(GIRDI, "utf8"));
  if (!Array.isArray(veri.ilanlar)) throw new Error("veri.json içinde ilanlar listesi yok");
  const r = await getir(RSS);
  if (!r.ok) throw new Error("RSS cevabı " + r.status);
  const hepsi = rssOku(await r.text());
  if (!hepsi.length) throw new Error("RSS okundu ama içinde ilan bulunamadı (biçim değişmiş olabilir)");
  const secilen = hepsi.filter(i => !i.kategori.split(",").map(t => t.trim()).filter(Boolean).every(t => ALINMAZ.includes(t)));

  const robotun = i => i.source_type === KAYNAK;
  const eskiler = new Map(veri.ilanlar.filter(i => i.link).map(i => [i.link, i]));
  const sayac = { yeni: 0, guncel: 0, cikan: 0, eksik: 0, atlanan: hepsi.length - secilen.length };
  const yeniRobot = [], gorulen = new Set();
  let istek = 0;

  for (const s of secilen) {
    gorulen.add(s.link);
    const eski = eskiler.get(s.link);
    if (eski && !robotun(eski)) continue; // elle eklenmiş ilan: dokunma
    if (eski && (!eski.islenmedi || (eski.kontrolGun === bugun && !eski.detayEksik))) { yeniRobot.push(eski); continue; } // işlenmiş ya da bugün bakılmış
    if (!eski && istek >= EN_FAZLA_YENI) continue; // kalanlar bir sonraki çalışmada
    istek++;
    const d = await servis("ilan/GetIlanPreviewPublic", s.guid);
    if (d === undefined) { // servis açılmadı
      if (eski) yeniRobot.push(eski); else { yeniRobot.push(rssIlan(s)); sayac.yeni++; sayac.eksik++; }
      continue;
    }
    if (!d || !d.bitTarih) { if (eski) sayac.cikan++; continue; }
    const alt = await servis("altilan/GetAltIlanInfoByIlanIdPublic", s.guid);
    if (alt === undefined) { if (eski) yeniRobot.push(eski); else { yeniRobot.push(rssIlan(s)); sayac.yeni++; sayac.eksik++; } continue; }
    const ilan = ilanYap(s, d, alt || []);
    if (eski) { const { kontrol, kontrolGun, ...a } = eski, { kontrol: k2, kontrolGun: g2, ...b } = ilan; if (JSON.stringify(a) !== JSON.stringify(b)) sayac.guncel++; }
    else sayac.yeni++;
    yeniRobot.push(ilan);
  }

  // RSS'ten düşen robot ilanları: süresi dolmuşsa 30 gün daha tut, dolmamışsa kaldırılmış mı bak
  for (const i of veri.ilanlar.filter(i => robotun(i) && !gorulen.has(i.link))) {
    if (i.son && i.son < bugun) { if (gunEkle(i.son, SAKLA_GUN) >= bugun) yeniRobot.push(i); else sayac.cikan++; continue; }
    if (!i.islenmedi || (i.kontrolGun === bugun && !i.detayEksik)) { yeniRobot.push(i); continue; }
    const d = await servis("ilan/GetIlanPreviewPublic", i.guid);
    if (d === undefined) { if (i.detayEksik) sayac.cikan++; else yeniRobot.push(i); continue; } // eksik ilan RSS'ten düştüyse kapanmıştır
    if (d) yeniRobot.push({ ...i, kontrol: trTarih(bugun), kontrolGun: bugun }); else sayac.cikan++;
  }
  // İşlenmiş robot ilanları da süresi dolduktan 30 gün sonra çıkar
  const kalan = yeniRobot.filter(i => !(i.son && i.son < bugun && gunEkle(i.son, SAKLA_GUN) < bugun));
  sayac.cikan += yeniRobot.length - kalan.length;
  kalan.sort((a, b) => (a.son || "9").localeCompare(b.son || "9") || a.kurum.localeCompare(b.kurum, "tr"));

  const ilanlar = [...veri.ilanlar.filter(i => !robotun(i)), ...kalan];
  const degisti = JSON.stringify(ilanlar) !== JSON.stringify(veri.ilanlar);
  console.log(`RSS: ${hepsi.length} ilan, ${sayac.atlanan} tanesi KPSS dışı tür olduğu için alınmadı.`);
  console.log(`Sonuç: ${sayac.yeni} yeni, ${sayac.guncel} güncellenen, ${sayac.cikan} çıkarılan. Dosyada ${kalan.length} robot ilanı var.`);
  if (servisYok) {
    const eksikler = kalan.filter(i => i.detayEksik).length;
    console.log(`::warning::İlan servisine ulaşılamadı (${servisYok}). ${eksikler} ilan son tarih ve kadro bilgisi olmadan duruyor; servis açılınca tamamlanır.`);
  }
  if (degisti) {
    veri.ilanlar = ilanlar;
    veri.surum = String(Date.now());
    fs.writeFileSync(CIKTI, JSON.stringify(veri, null, 1) + "\n");
    console.log(CIKTI + " güncellendi.");
  } else console.log("Değişiklik yok, dosya yazılmadı.");
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `degisti=${degisti}\n`);
}

main().catch(e => { console.error("HATA: " + e.message); process.exit(1); });
