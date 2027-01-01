// KPSS İlan Bul - ilan eşleştirme kuralları (aday profili + ilan -> uyar / uygun / kontrol / uymaz).
// İki yerde çalışır: uygulamanın kendisi (index.html) ve Android'in arka plan bildirim işi
// (BildirimIsi.java, telefonun JavaScript motorunda). İkisi aynı sonucu versin diye kural tek yerde.
// Bu dosyada sayfaya (document, localStorage) dokunan kod olmaz; tarih ve harf işlemleri Intl'e bağlı değildir.
// Kullandığı ortak kod: kariyerkapisi.js (KK), bundan önce yüklenir.

// Türkçe küçük harf: I -> ı, İ -> i (telefonun arka plan motorunda dil desteği olmayabilir)
const kucuk=t=>String(t??"").replace(/İ/g,"i").replace(/I/g,"ı").toLowerCase();
const iki=n=>String(n).padStart(2,"0");
const yerelGun=d=>d.getFullYear()+"-"+iki(d.getMonth()+1)+"-"+iki(d.getDate());
// Bugünün tarihi (YYYY-AA-GG, telefonun saatiyle). Arka plan işi BUGUN'u kendisi verir
const bugunStr=()=>globalThis.BUGUN||yerelGun(new Date());
// Türkiye tarihi (UTC+3, yaz saati yok): Kariyer Kapısı kayıtlarının günü
const trGun=ms=>new Date(ms+3*36e5).toISOString().slice(0,10);
const gecerli=t=>/^\d{4}-\d\d-\d\d$/.test(t)&&!isNaN(Date.parse(t));
const ozetle=t=>{let h=0;for(const c of t)h=(h*31+c.charCodeAt(0))|0;return(h>>>0).toString(36)};
const sinif={lise:"Ortaöğretim",onlisans:"Önlisans",lisans:"Lisans"};

// Ust sinif ehliyet kapsadigi siniflari da surdurur (Karayollari Trafik Yonetmeligi 85. madde)
const EHL={A1:["M"],A2:["M","A1"],A:["M","A1","A2"],B1:["M"],F:["M"],G:["M"],B:["M","B1","F"],BE:["M","B","B1","F"],
  C1:["M","B","B1","F"],C1E:["M","B","BE","B1","C1","F"],C:["M","B","B1","C1","F"],CE:["M","B","BE","B1","C","C1","C1E","F"],
  D1:["M","B","B1","F"],D1E:["M","B","BE","B1","D1","F"],D:["M","B","B1","D1","F"],DE:["M","B","BE","B1","D","D1","D1E","F"]};
const EHLG=[["Motosiklet",["M","A1","A2","A"]],["Otomobil",["B1","B","BE"]],["Kamyon",["C1","C1E","C","CE"]],["Minibüs ve otobüs",["D1","D1E","D","DE"]],["Traktör (F) ve iş makinesi (G)",["F","G"]]];
const ehliyetler=u=>[].concat(u.e||[]);
const ehliyetVar=(u,e)=>{const l=ehliyetler(u),s=new Set(l.flatMap(x=>[x,...(EHL[x]||[])]));
  // CE ile birlikte D varsa DE, D1, D1E; DE ile birlikte C varsa CE, C1, C1E de surulebilir
  if(l.includes("CE")&&s.has("D"))["DE","D1","D1E"].forEach(x=>s.add(x));
  if(l.includes("DE")&&s.has("C"))["CE","C1","C1E"].forEach(x=>s.add(x));
  return s.has(e)};
// SRC1 sahibi SRC2'yi, SRC3 sahibi SRC4'u almis sayilir
const BELGE={"SRC1 belgesi":["SRC2 belgesi"],"SRC3 belgesi":["SRC4 belgesi"]};
const belgeVar=(u,b)=>(u.s||[]).some(x=>x===b||(BELGE[x]||[]).includes(b));
// Lisede ilan "Alan: Dal" yazar. Aday yalniz alanini sectiyse alan eslesir, dali kontrol etmesi istenir
const ayni=(a,b)=>kucuk(a).trim()===kucuk(b).trim();
const alan=t=>kucuk(t.split(":")[0]).replace(/ teknoloji(si|leri)( ve iklimlendirme)?$/,"").trim();
const bolumUyar=(b,u)=>ayni(b,u.b)||(u.d==="lise"&&alan(b)===alan(u.b)&&(!u.b.includes(":")||!b.includes(":")));
const dalBelirsiz=(q,u)=>u.d==="lise"&&q.b.length>0&&!u.b.includes(":")&&!q.b.some(b=>ayni(b,u.b)||!b.includes(":"));
// Yas, ilanin son basvuru gunundeki tamamlanmis yastir (ilanlar "35 yasini doldurmamis" gibi yazar). Eski kayitlarda dogum tarihi yoksa girilen yas kullanilir
const yas=(u,t)=>{if(!u.dt)return +u.y||0;const [a,b,c]=u.dt.split("-").map(Number),[x,y,z]=(gecerli(t)&&t[0]!=="9"?t:bugunStr()).split("-").map(Number);return x-a-(y<b||(y===b&&z<c)?1:0)};
// Bos il listesi tum Turkiye demektir
const ilUyar=(i,q,il)=>!yer(i,q).length||yer(i,q).some(x=>ayni(x,il));
// Adayin il, tur ve kurum tercihleri: sartlari islenmemis ilanlarda da kullanilir
const tercih=(i,q,u)=>(!u.il?.length||u.il.some(x=>ilUyar(i,q,x)))&&(!u.t?.length||u.t.includes(i.tur))&&(!u.k?.length||u.k.includes(i.kurum)||u.k.includes(i.grup));
// KPSS puan turleri: her ogrenim duzeyinin ana puani. Lisans mezunu alan puanlarini (P1-P48, P121) ayrica ekleyebilir
const ANA={lise:"P94",onlisans:"P93",lisans:"P3"};
const PTUR=[...Array.from({length:48},(_,k)=>"P"+(k+1)),"P121"].filter(t=>t!=="P3");
// Kadronun istedigi puan turu: yazilmamissa kadronun (yoksa adayin) ogrenim duzeyinin ana puani
const ptur=(q,u)=>q.pt||ANA[q.d]||ANA[u?.d]||"";
// Adayin bir puan turundeki puani ve yili: ana puan p/ky alanlarinda, digerleri pu listesinde
const puanAl=(u,t)=>t&&t===ANA[u.d]?{p:+u.p||0,y:u.ky||""}:(u.pu||[]).find(x=>x.t===t)||{p:0,y:""};
// Puan turu (pt) ya da en az puan (p) yazan kadro KPSS ister; ilanda KPSS yili varsa adayin o puaninin yili listede olmali
const kpssUyar=(i,q,u)=>{if(!q.p&&!q.pt)return true;const k=puanAl(u,ptur(q,u));return k.p>0&&k.p>=q.p&&(!i.kpssYil?.length||i.kpssYil.map(String).includes(String(k.y)))};
// Kadroya ozel yas siniri ilaninkinin yerine gecer
const yasUyar=(i,q,u)=>{const y=yas(u,i.son);return y>=(q.yasMin||18)&&y<=(q.yasMax||i.yasMax)};
// Boy-kilo: kilo ile boyun 100'den fazlasi arasindaki fark (ornek 170 cm -> 70). Yalniz kadroda kgFark yaziliysa bakilir; kgAlt alt siniri ayri verir
const boyUyar=(q,u)=>(!q.boy||u.boy>=q.boy)&&(!q.kgFark||(u.boy>0&&u.kg>0&&u.kg-(u.boy-100)<=q.kgFark&&(u.boy-100)-u.kg<=(q.kgAlt||q.kgFark)));
// Sartlari islenmemis ilan (robotun ekledigi ya da kadrosu girilmemis) hicbir adaya "uygun" sayilmaz; "kontrol et" gosterilir
const uyar=(i,q,u)=>!i.islenmedi&&(!q.d||q.d===u.d)&&(!q.b.length||q.b.some(b=>bolumUyar(b,u)))&&kpssUyar(i,q,u)&&yasUyar(i,q,u)&&(!q.e||ehliyetVar(u,q.e))&&(!q.c||u.c===q.c)&&boyUyar(q,u)&&(!q.s||belgeVar(u,q.s))&&(!q.dy||u.dy>=q.dy)&&(!q.yds||u.yds>=q.yds)&&(!q.ao||!u.ogr)&&tercih(i,q,u);
// ---- Otomatik okunan sartlar (robot ilanlari) ----
// Sartlari elle islenmemis ilanda kadronun resmi metni kariyerkapisi.js ile okunur. Okuma hatali olabilir:
// ilan yalnizca acikca okunan bir sarta uymayinca elenir (ogrenim, puan, yas, cinsiyet...), emin olunamayan hicbir sey gizlenmez.
const OTO=new WeakMap(),GENEL=new WeakMap();
const otoAl=(i,q)=>{
  if(!i.islenmedi||!globalThis.KK?.sartOku||q.ad==="Pozisyon bilgisi eksik")return null;
  let o=OTO.get(q);if(o)return o;
  if(!GENEL.has(i))GENEL.set(i,{g:KK.genelMetin(i),b:KK.basTarih(i)});
  o=KK.sartOku(q,GENEL.get(i).g);OTO.set(q,o);return o;
};
const yazi=t=>kucuk(t).replace(/[-–/]/g," ").replace(/[^a-zçğıöşü0-9 ]/g," ").replace(/\s+/g," ").trim();
const gecer=(m,t)=>!!t&&(" "+m+" ").includes(" "+t+" ");
// Adayin bolumu kadronun adinda ya da metninde geciyor mu. Lisede "Alan: Dal": metin dal sayiyorsa dal da tutmali
function bolumMetinde(q,u){
  if(!u.b||u.b==="Genel / diğer")return false;
  const m=yazi(q.ad+" "+(q.ek||""));
  if(u.d!=="lise")return gecer(m,yazi(u.b));
  const [a,d]=u.b.split(":"),al=yazi(alan(a));
  if(!gecer(m,al)&&!gecer(m,yazi(a)))return false;
  return !/ dal(ı|ın|ından|lar|ları|larının|larından) /.test(" "+m+" ")||/alanı ve dallar|tüm dal|herhangi bir dal/.test(m)||(!!d&&gecer(m,yazi(d)));
}
function otoYas(i,o,u){
  if(u.dt&&(o.dogSonra||o.dogOnce))return(!o.dogSonra||u.dt>=o.dogSonra)&&(!o.dogOnce||u.dt<=o.dogOnce);
  if(!o.yasMax&&!o.yasMin)return undefined;
  // Yas hangi gune gore sayiliyorsa o gun; belli degilse basvuru suresinin en erken ve en gec gunu
  const son=gecerli(i.son)&&i.son[0]!=="9"?i.son:bugunStr(),bas=GENEL.get(i)?.b||son,r=o.yasRef;
  const erken=r==="son"?son:r==="ilk"||r==="bas"?bas:bas.slice(0,4)+"-01-01",gec=r==="son"?son:r==="ilk"?bas:r==="bas"?son:null;
  const y1=yas(u,erken),y2=gec?yas(u,gec):null;
  if(o.yasMax&&y1>o.yasMax)return false;
  if(o.yasMin&&gec&&y2<o.yasMin)return false;
  if(!gec||(o.yasMax&&y2>o.yasMax)||(o.yasMin&&y1<o.yasMin))return null;
  return true;
}
// Sonuc: s = "uygun" (okunan her sart uyuyor), "uymaz" (en az bir sarta acikca uymuyor), "kontrol"; n = nedenler
function otoDurum(i,q,u){
  const o=otoAl(i,q);if(!o)return{s:"kontrol",n:[]};
  const r=[],ek=(v,t)=>r.push([v,t]);
  ek(o.d?o.d===u.d:null,o.d?sinif[o.d]+" mezunu":"öğrenim şartı");
  if(o.kpss){
    const tl=o.pt||[],k=tl.map(t=>puanAl(u,t)).filter(x=>x.p>0),iyi=k.filter(x=>!o.p||x.p>=o.p);
    let v=!tl.length||!k.length?null:!iyi.length?false:!o.yil?.length||iyi.some(x=>o.yil.includes(+x.y))?true:iyi.some(x=>!x.y)?null:false;
    if(o.kpssSecmeli&&v===false)v=null;
    ek(v,"KPSS "+(tl.length?tl.slice(0,4).join("/")+(tl.length>4?"…":""):"puanı")+(o.p?" en az "+o.p:"")+(o.yil?.length?" ("+o.yil.join(" veya ")+")":"")+(v===null&&tl.length&&!k.length?", bu puan türün profilinde yok":""));
  }
  const y=otoYas(i,o,u);if(y!==undefined)ek(y,o.dogSonra||o.dogOnce?[o.dogSonra&&o.dogSonra.split("-").reverse().join(".")+" ve sonrası",o.dogOnce&&o.dogOnce.split("-").reverse().join(".")+" ve öncesi"].filter(Boolean).join(", ")+" doğumlu":[o.yasMin&&"en az "+o.yasMin,o.yasMax&&"en fazla "+o.yasMax].filter(Boolean).join(", ")+" yaş");
  if(o.c)ek(u.c?u.c===o.c:false,o.c==="K"?"yalnız kadın adaylar":"yalnız erkek adaylar");
  const el=o.e?[o.e]:o.eVeya||o.eHep;
  if(el){const var_=o.eHep?el.every(e=>ehliyetVar(u,e)):el.some(e=>ehliyetVar(u,e));ek(var_?true:ehliyetler(u).length?false:null,el.join(o.eHep?" ve ":" veya ")+" sınıfı ehliyet")}
  else if(o.eCok)ek(null,"ehliyet şartı");
  if(o.eSure)ek(null,"ehliyetin alınma tarihi şartı");
  for(const b of o.belge||[])ek(belgeVar(u,b)?true:null,b);
  if(o.dy)ek(u.dy>0&&u.dy<o.dy?false:null,"en az "+o.dy+" yıl deneyim");
  else if(o.tecrube)ek(null,"deneyim şartı");
  if(o.yds)ek(o.yds>1&&u.yds>0&&u.yds<o.yds?false:null,"yabancı dil"+(o.yds>1?" en az "+o.yds:"")+" şartı");
  if(o.belgeDiger)ek(null,"belge/sertifika şartı");
  if(o.ao&&u.ogr)ek(false,"örgün öğrenci olmamak");
  if(o.boy)ek(u.boy?u.boy>=o.boy:null,"en az "+o.boy+" cm boy");
  if(o.kilo)ek(null,"boy-kilo şartı");
  ek(o.bolum==="yok"||o.bolum==="her"||bolumMetinde(q,u)||null,"bölüm şartı");
  const f=v=>r.filter(x=>x[0]===v).map(x=>x[1]);
  if(f(false).length)return{s:"uymaz",n:f(false)};
  return o.d&&r.every(x=>x[0]===true)?{s:"uygun",n:[]}:{s:"kontrol",n:f(null)};
}
// Ilanin aday icin en iyi durumu: uyan > uygun > kontrol > uymaz (kadrolardan en iyisi)
const SIRA={uyan:0,uygun:1,kontrol:2,uymaz:3};
const ilanDurum=(i,u)=>i.pozisyonlar.map(q=>durum(i,q,u)).sort((a,b)=>SIRA[a]-SIRA[b])[0]||"uymaz";
// Adayin bu kadroya gore durumu: elle islenmis ilanda uyar(), robot ilaninda otomatik okuma
const durum=(i,q,u)=>!i.islenmedi?(uyar(i,q,u)?"uyan":"uymaz"):!tercih(i,q,u)?"uymaz":otoDurum(i,q,u).s;
const yer=(i,q)=>q.il||i.il||[];
const IL="Adana Adıyaman Afyonkarahisar Ağrı Aksaray Amasya Ankara Antalya Ardahan Artvin Aydın Balıkesir Bartın Batman Bayburt Bilecik Bingöl Bitlis Bolu Burdur Bursa Çanakkale Çankırı Çorum Denizli Diyarbakır Düzce Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane Hakkari Hatay Iğdır Isparta İstanbul İzmir Kahramanmaraş Karabük Karaman Kars Kastamonu Kayseri Kırıkkale Kırklareli Kırşehir Kilis Kocaeli Konya Kütahya Malatya Manisa Mardin Mersin Muğla Muş Nevşehir Niğde Ordu Osmaniye Rize Sakarya Samsun Siirt Sinop Sivas Şanlıurfa Şırnak Tekirdağ Tokat Trabzon Tunceli Uşak Van Yalova Yozgat Zonguldak";
function temizle(v){
  if(!v||!Array.isArray(v.ilanlar))throw 0;
  const gor=new Set(),ilanlar=[],ilm=new Map(IL.split(" ").map(t=>[kucuk(t),t]));
  // Il adlarini resmi yazimina cevir: "ankara" -> "Ankara"
  const ilNorm=a=>Array.isArray(a)?a.map(t=>ilm.get(kucuk(String(t)).trim())||String(t).trim()):a;
  for(const x of v.ilanlar){
    if(!x||typeof x!=="object")continue;
    const poz=(Array.isArray(x.pozisyonlar)?x.pozisyonlar:[]).filter(Boolean).map(q=>({...q,ad:q.ad||"Pozisyon bilgisi eksik",d:q.d||"",p:+q.p||0,pt:/^P\d{1,3}$/.test(q.pt)?q.pt:"",b:Array.isArray(q.b)?q.b:[],il:ilNorm(q.il),yasMin:+q.yasMin||0,yasMax:+q.yasMax||0,kgFark:+q.kgFark||0,kgAlt:+q.kgAlt||0}));
    const eksik=[!x.baslik&&!poz.length&&"başlık",!x.kurum&&"kurum",!gecerli(x.son)&&"son tarih",!/^https:\/\//.test(x.link)&&"kaynak"].filter(Boolean);
    const anahtar=ozetle(kucuk([x.kurum,x.baslik,x.son,x.il,...poz.map(q=>q.ad+(q.il||""))].join("|")));
    if(gor.has(anahtar))continue;gor.add(anahtar);
    ilanlar.push({...x,id:x.id||ozetle([x.kurum,x.link,...poz.map(q=>q.ad)].join("|")),kurum:x.kurum||x.baslik||"Kurum belirtilmemiş",tur:x.tur||"Memur",son:gecerli(x.son)?x.son:"9999-12-31",link:eksik.includes("kaynak")?"":x.link,yasMax:+x.yasMax||99,il:ilNorm(x.il),pozisyonlar:poz.length?poz:[{ad:"Pozisyon bilgisi eksik",d:"",p:0,b:[]}],islenmedi:!!x.islenmedi||!poz.length,eksik,source_type:x.source_type||"elle",last_seen:bugunStr()});
  }
  return{...v,reklamlar:v.reklamlar||[],osym_takvimi:(v.osym_takvimi||[]).filter(x=>x&&x.ad&&gecerli(x.sinav_tarihi)),ilanlar,haberler:(v.haberler||[]).filter(h=>h&&h.baslik).map(h=>({...h,detay:h.detay||""}))};
}

// ---- Kariyer Kapısı'ndan tamamlanan ilanlar ----
// Robotun GitHub'dan alamadığı son tarih ve kadrolar telefonda Kariyer Kapısı'ndan tamamlanır.
// kk: {guid: {gun, ilan} | {yok: gün}}. Tamamlanan ilan kkTamam işareti taşır; site ilanı kendisi tamamlarsa kayıt silinir.
const kkUygula=(v,kk)=>Array.isArray(v?.ilanlar)?{...v,ilanlar:v.ilanlar.map(i=>i?.detayEksik&&kk[i.guid]?.ilan?{...kk[i.guid].ilan,kkTamam:1}:i)}:v;
const kkGerek=i=>(i.detayEksik||i.kkTamam)&&i.guid;
function kkTemizle(kk,ilanlar){const g=new Set(ilanlar.filter(kkGerek).map(i=>i.guid));for(const k of Object.keys(kk))if(!g.has(k))delete kk[k]}
// Her ilan bir kez sorulur; son tarih uzatılabildiği için 3 günde bir yenilenir. Kaldırılmış görünen ilan ertesi gün yeniden sorulur
const kkSor=(ilanlar,kk,bugun,eski)=>ilanlar.filter(i=>{if(!kkGerek(i)||i.arsiv)return false;const k=kk[i.guid];return !k||(k.yok?k.yok!==bugun:k.gun<=eski)});
// d: ilan servisi cevabı, alt: kadro servisi cevabı (null: ilan kaldırılmış)
const kkKayit=(i,d,alt,bugun)=>d&&d.bitTarih?{gun:bugun,ilan:KK.ilanYap({guid:i.guid,link:i.link,baslik:i.kurum+" - "+(i.baslik||""),kategori:i.tur},d,Array.isArray(alt)?alt:[],bugun)}:{yok:bugun};
// Tamamlanan kaydı listedeki ilanın yerine koy (arşivdeki ilan arşivde kalır)
const kkYerine=(ilanlar,kk)=>ilanlar.map(i=>{if(!kkGerek(i))return i;const k=kk[i.guid]?.ilan;if(!k)return i;const y=temizle({ilanlar:[{...k,kkTamam:1}]}).ilanlar[0];return i.arsiv?{...y,arsiv:1}:y});

// ---- Arka plan bildirimi (Android) ----
// BildirimIsi.java sırayla çağırır: hazirla -> (her ilan için) cevap -> bul -> parca. Metinler JSON olarak gelir ve gider.
globalThis.ARKA={
  v:null,kk:{},cikti:"",
  // İlan dosyasını hazırlar; Kariyer Kapısı'na sorulacak ilan numaralarını döndürür (en fazla sinir tane)
  hazirla(veriMetin,kkMetin,sinir){
    let kk={};try{kk=JSON.parse(kkMetin||"{}")||{}}catch(e){}
    const v=temizle(kkUygula(JSON.parse(veriMetin),kk));kkTemizle(kk,v.ilanlar);
    ARKA.v=v;ARKA.kk=kk;
    return JSON.stringify(kkSor(v.ilanlar,kk,trGun(Date.now()),trGun(Date.now()-3*864e5)).slice(0,sinir||20).map(i=>i.guid));
  },
  // Bir ilanın servis cevaplarını işler
  cevap(guid,dMetin,altMetin){
    const i=ARKA.v.ilanlar.find(x=>x.guid===guid);if(!i)return"yok";
    const j=t=>{try{return t?JSON.parse(t):null}catch(e){return null}};
    ARKA.kk[guid]=kkKayit(i,j(dMetin),j(altMetin),trGun(Date.now()));return"ok";
  },
  // Adaylardan birine uyan (kesin ya da otomatik okumaya göre uygun görünen), açık ve daha önce görülmemiş/bildirilmemiş ilanlar
  bul(adaylarMetin,gorulenMetin,bildirilenMetin){
    const j=t=>{try{return JSON.parse(t||"[]")||[]}catch(e){return[]}};
    const adaylar=j(adaylarMetin).filter(u=>u&&u.d),gor=new Set(j(gorulenMetin)),bil=new Set(j(bildirilenMetin));
    const ilanlar=kkYerine(ARKA.v.ilanlar,ARKA.kk),b=bugunStr();
    const uyan=ilanlar.filter(i=>i.son>=b&&!i.arsiv&&adaylar.some(u=>{const s=ilanDurum(i,u);return s==="uyan"||s==="uygun"}));
    const yeni=uyan.filter(i=>!gor.has(i.id)&&!bil.has(i.id));
    const ids=new Set(ilanlar.map(i=>i.id));
    ARKA.cikti=JSON.stringify(ARKA.kk);
    return JSON.stringify({yeni:yeni.map(i=>i.id),kurumlar:[...new Set(yeni.map(i=>i.kurum))].slice(0,3),tek:adaylar.length===1,
      bildirilen:[...bil].filter(x=>ids.has(x)),kkBoy:ARKA.cikti.length});
  },
  // Güncel Kariyer Kapısı kayıtlarını parça parça verir (telefonun JavaScript köprüsünün boyut sınırı için)
  parca(n,boy){return ARKA.cikti.slice(n*boy,(n+1)*boy)}
};

