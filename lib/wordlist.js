'use strict';

/**
 * "So'z topish" o'yini uchun o'zbekcha (lotin) so'zlar ro'yxati — qo'lda tuzilgan.
 * Faqat 4–5 "katak"li (tile) so'zlar olinadi: sh, ch, o', g' har biri BITTA katak.
 * Format: kategoriya: so'z so'z ...   Admin panelda ro'yxatni to'ldirish mumkin.
 */
const RAW = `
Hayvon: ayiq bo'ri tulki quyon sher echki sigir buzoq qo'zi eshak tuya mushuk baliq ilon bug'u kiyik tovus o'rdak tovuq yilqi pashsha chivin chayon qarg'a bulbul ho'kiz buqa zebra panda koala lochin bars fil kapalak
O'simlik: terak chinor qayin archa paxta sholi arpa makka olma behi anor uzum o'rik gilos lola nok tol gul bog'
Oziq-ovqat: manti somsa norin palov tuxum qatiq shakar sabzi piyoz karam qovun limon kofe asal qand guruch no'xat pista bodom mayiz qiyma kabob chay non go'sht banan shirin
Tabiat: quyosh osmon bulut shamol daryo buloq o'rmon vodiy olov havo bahor tuman yashin dovul orol tepa yomg'ir qor sel tong shom kech
Uy-ro'zg'or: eshik devor shift xona stol stul kursi parda gilam oyna chiroq qozon idish qoshiq vilka pichoq kosa kalit qulf soat radio lampa pechka bolta arra bolg'a tesha kurak omoch o'roq arqon savat xalta chelak paqir sovun sochiq taroq ko'zgu ko'rpa
Kiyim: palto do'ppi etik tufli kamar ro'mol chopon nimcha sharf shim
Tana: oyoq quloq burun og'iz bo'yin yelka qorin tizza yurak jigar suyak teri miya yonoq
Oila: bobo buvi amaki xola tog'a amma jiyan o'g'il kelin kuyov do'st bola yigit ayol erkak odam xalq oila
Joy: shahar ko'cha bozor do'kon hovli pochta metro bekat vatan saroy bank bog'cha
Kasb: oshpaz cho'pon usta ishchi shoir kuychi askar hakam vrach tabib savdo
Maktab: kitob qalam sinf dars baho savol javob test yozuv harf matn o'yin doska parta bilim fikr xato to'g'ri
Raqam-rang: ikki to'rt olti yetti ming yarim qizil sariq yashil qora pushti
Fe'l: o'tir boshla tugat qayt uxla yugur sakra kuyla yasa qara ishla
Sifat: katta kichik uzun qisqa past yaxshi yomon go'zal issiq sovuq yangi eski sekin og'ir yengil toza iflos semiz ozg'in baxt keng dono botir jasur achchiq
Transport: kema qayiq taksi arava
Texnika: ekran dastur sayt fayl rasm robot quvvat
Vaqt: kecha bugun hafta
Umumiy: dunyo hayot sevgi mehr orzu vaqt
`;

/** Matnni katak (tile)larga ajratadi; mumkin bo'lmasa null */
function tokenize(word) {
  const s = String(word || '').toLowerCase().replace(/[ʻʼ’‘`´]/g, "'").trim();
  const out = [];
  const L = 'abdefghijklmnopqrstuvxyz';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]; const n = s[i + 1];
    if (c === 's' && n === 'h') { out.push('sh'); i++; }
    else if (c === 'c' && n === 'h') { out.push('ch'); i++; }
    else if ((c === 'o' || c === 'g') && n === "'") { out.push(c + "'"); i++; }
    else if (L.includes(c)) out.push(c);
    else return null;
  }
  return out;
}

const MIN_TILES = 4;
const MAX_TILES = 5;
const normalize = (w) => { const t = tokenize(w); return t ? t.join('') : null; };
const validWord = (w) => { const t = tokenize(w); return !!t && t.length >= MIN_TILES && t.length <= MAX_TILES; };

/** [{ word, category }] — takrorsiz, faqat yaroqli (4–5 katak) */
function seedWords() {
  const seen = new Set(); const out = [];
  for (const line of RAW.split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const category = line.slice(0, i).trim();
    for (const w of line.slice(i + 1).trim().split(/\s+/)) {
      if (!w || !validWord(w)) continue;
      const word = w.toLowerCase();
      if (seen.has(word)) continue;
      seen.add(word); out.push({ word, category });
    }
  }
  return out;
}

module.exports = { tokenize, normalize, validWord, seedWords, MIN_TILES, MAX_TILES };
