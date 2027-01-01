// KPSS İlan Bul - ilan robotu
// Kariyer Kapısı'nın resmi RSS akışından güncel kamu ilanlarını okur, her yeni ilanın
// son başvuru tarihini, kadrolarını ve resmi şart metnini herkese açık ilan servisinden alır
// ve www/veri.json dosyasına "şartları işlenmedi" olarak yazar.
// Elle eklenen ilanlara ve şartları işlenmiş (islenmedi alanı olmayan) ilanlara dokunmaz.
// Kullanım: node robot/ilan-robotu.mjs [girdi.json] [cikti.json]
import fs from "node:fs";
import dns from "node:dns/promises";
import { createRequire } from "node:module";

// Kariyer Kapısı ilanını uygulama biçimine çeviren kod uygulamayla ortak: www/kariyerkapisi.js
const { KAYNAK, API, YOL, trTarih, duzgun, tur, ilanYap } = createRequire(import.meta.url)("../www/kariyerkapisi.js");

const GIRDI = process.argv[2] || "www/veri.json";
const CIKTI = process.argv[3] || GIRDI;
const RSS = "https://kariyerkapisi.gov.tr/RSS";
const UA = "Mozilla/5.0 (compatible; ilan-robotu/1.0)";
const SAKLA_GUN = 30; // son başvurudan bu kadar gün sonra robot ilanı dosyadan çıkar
const EN_FAZLA_YENI = 80; // bir çalışmada en fazla bu kadar ilanın ayrıntısı istenir

// KPSS ile ilgisi olmayan ilan türleri alınmaz (akademik kadrolar ALES ile alınır)
const ALINMAZ = ["Öğretim Üyesi", "Öğretim Görevlisi", "Araştırma Görevlisi", "Askeri Personel İlanları",
  "Yurt Dışı Eğitim İlanları", "Belge Başvurusu İlanları", "Görevde Yükselme ve Unvan Değişikliği İlanları",
  "Yeterlik Sınavı İlanları"];

const bekle = ms => new Promise(r => setTimeout(r, ms));
const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const gunEkle = (t, n) => new Date(Date.parse(t) + n * 864e5).toISOString().slice(0, 10);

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
    const d = await servis(YOL.ilan, s.guid);
    if (d === undefined) { // servis açılmadı
      if (eski) yeniRobot.push(eski); else { yeniRobot.push(rssIlan(s)); sayac.yeni++; sayac.eksik++; }
      continue;
    }
    if (!d || !d.bitTarih) { if (eski) sayac.cikan++; continue; }
    const alt = await servis(YOL.kadro, s.guid);
    if (alt === undefined) { if (eski) yeniRobot.push(eski); else { yeniRobot.push(rssIlan(s)); sayac.yeni++; sayac.eksik++; } continue; }
    const ilan = ilanYap(s, d, alt || [], bugun);
    if (eski) { const { kontrol, kontrolGun, ...a } = eski, { kontrol: k2, kontrolGun: g2, ...b } = ilan; if (JSON.stringify(a) !== JSON.stringify(b)) sayac.guncel++; }
    else sayac.yeni++;
    yeniRobot.push(ilan);
  }

  // RSS'ten düşen robot ilanları: süresi dolmuşsa 30 gün daha tut, dolmamışsa kaldırılmış mı bak
  for (const i of veri.ilanlar.filter(i => robotun(i) && !gorulen.has(i.link))) {
    if (i.son && i.son < bugun) { if (gunEkle(i.son, SAKLA_GUN) >= bugun) yeniRobot.push(i); else sayac.cikan++; continue; }
    if (!i.islenmedi || (i.kontrolGun === bugun && !i.detayEksik)) { yeniRobot.push(i); continue; }
    const d = await servis(YOL.ilan, i.guid);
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
