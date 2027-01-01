const CONFIG={
  veriUrl:"https://serkanmisirli.github.io/kamupersonel/veri.json",   // yayindaki veri.json adresi (https://...)
  siteUrl:"https://serkanmisirli.github.io/kamupersonel/",   // yayindaki site adresi (https://...); paylas linkleri bunu kullanir, bossa resmi ilan linki paylasilir
  // Play Console'daki urun kimlikleriyle birebir ayni olmali
  destekUrunleri:[{id:"destek_1x",ad:"1x Destek"},{id:"destek_3x",ad:"3x Destek"},{id:"destek_5x",ad:"5x Destek"}],
  destekAcik:false, // Play Billing hazir olunca true; alt seritte "Uygulamayi destekle" karti da o zaman gorunur
  ihbarForm:"",     // Google Form on dolu linki; {id} ve {kod} yer tutuculu
  iletisimForm:"",
  // Sponsor gelince doldur (gorseli siteye yukle, takip parametresi ekleme)
  sponsor:{metin:"",gorsel:"",link:""}
};
