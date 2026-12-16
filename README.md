# ZiyoTest (Express + Supabase, Render'da deploy)

Login → fanlar → fan ichidagi testlar → test → natija (bazaga saqlanadi) + admin panel (savollarni tahrirlash, Word/PDF eksport, natijalar, foydalanuvchilar).

## 1. Supabase

1. [supabase.com](https://supabase.com) da yangi loyiha oching.
2. **SQL Editor** → `database.sql` ichidagi hammasini joylab **Run** bosing. Bu bitta fayl bo'sh bazani ham, eski tuzilmadagi bazani ham (ma'lumotlarni saqlab) to'g'ri holatga keltiradi; qayta ishga tushirish xavfsiz.
3. **Project Settings → API** dan oling:
   - `Project URL` → `SUPABASE_URL`
   - `service_role` kaliti → `SUPABASE_SERVICE_ROLE_KEY` (**faqat serverda, hech qachon frontendga qo'ymang**)

## 2. Render

1. Loyihani GitHub'ga yuklang (`.env` va `node_modules` `.gitignore`da).
2. Render → **New → Blueprint** (yoki **Web Service**) → repo'ni tanlang. `render.yaml` hammasini o'zi sozlaydi.
   Qo'lda sozlasangiz: Build `npm install`, Start `node server.js`, Health check `/healthz`.
3. **Environment** bo'limida kiriting:

| O'zgaruvchi | Qiymat |
|---|---|
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role kaliti |
| `JWT_SECRET` | uzun tasodifiy satr (Blueprint o'zi yaratadi) |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | birinchi admin hisobi (server ishga tushganda yaratiladi) |
| `NODE_VERSION` | Render'da `22` qo'ying (PDF import uchun Node 20.16+ kerak) |
| `ALLOW_REGISTER` | `false` qilsangiz, talabalar o'zi ro'yxatdan o'ta olmaydi |

4. Deploy tugagach, admin login/paroli bilan kiring va **Admin panel** → **Fanlar** orqali fan va savollar qo'shing. Parolni **Profil**dan almashtiring.

## 3. Lokal ishga tushirish

```bash
npm install
cp .env.example .env   # qiymatlarni to'ldiring
npm start              # http://localhost:3000
npm test               # Supabase'siz, soxta baza bilan sinov
```

## Imkoniyatlar

**Talaba:** ro'yxatdan o'tish/kirish, fanlar ro'yxati → fanni tanlab, ichidagi testlardan birini tanlash, taymerli test (savol navigatsiyasi, javoblar sahifa yangilansa ham saqlanadi, vaqt tugasa avtomatik yakunlanadi), natija va xatolar tahlili (izoh bilan), natijalar tarixi, fan bo'yicha top-10 reyting, parol almashtirish.

**Admin:**
- Boshqaruv: umumiy statistika, fanlar bo'yicha o'rtacha ball va o'tish foizi, so'nggi natijalar
- Fanlar: yaratish/tahrirlash/o'chirish; har bir fan ichida bir nechta **test** (1-test, 2-test …)
- Testlar: nomi, vaqt chegarasi, testdagi savollar soni (tasodifiy tanlanadi), o'tish bali, aralashtirish, javoblarni ko'rsatish, faol/yashirin
- Savollar (har bir test ichida): qo'shish, **tahrirlash**, o'chirish, qidirish (2–6 variant, izoh), **Word / PDF / matndan import** (javobsizlarini keyin belgilash bilan)
- **Eksport:** test → Word (.docx) yoki PDF, javoblar kalitisiz yoki kalit bilan; natijalar → Excel uchun CSV
- Natijalar: fan/ism bo'yicha filtr, batafsil ko'rish, o'chirish
- Foydalanuvchilar: bloklash, admin qilish, parolni tiklash, o'chirish

## Coin, Reyting, Challenge va Do'kon

- **Coin:** har bir testning **birinchi urinishida** har to'g'ri javob uchun +1 🪙. Qayta topshirish coin bermaydi.
- **Reyting:** haftalik (dushanbadan), oylik (1-sanadan) va umumiy. Faqat test va Challenge'dan yig'ilgan coin hisoblanadi (xarid va admin bergan coin reytingga kirmaydi). Admin "O'tgan hafta / O'tgan oy" liderlarini ham ko'radi.
- **🔥 Challenge:** kunlik test, bosh sahifaning eng tepasida. Kuniga 1 urinish, har to'g'ri javob uchun admin belgilagan coin (standart 2). Ketma-ket kunlar seriyasi ko'rsatiladi. Admin: Challenge yaratadi, savol qo'shadi/import qiladi yoki mavjud testlardan "Avtomatik savol tanlash".
- **🛍 Do'kon:** admin sovg'a nomi, narxi, rasmi va ombordagi sonini kiritadi. Talaba coin evaziga buyurtma beradi; admin "Buyurtmalar"da kim buyurtma berganini ko'radi, holatini o'zgartiradi. Buyurtmani bekor qilsa coin qaytadi va sovg'a omborga qaytadi.
- Buyurtma berganda talaba **telefon raqamini** kiritadi (admin "Buyurtmalar"da ko'radi va bosib qo'ng'iroq qiladi).
- **🔔 Bildirishnomalar:** admin yangi buyurtma va Premium so'rovlari haqida, talaba esa buyurtma holati, Premium va admin bergan coin haqida xabar oladi. Sahifa ochiq tursa har daqiqada yangilanadi.
- Admin istalgan foydalanuvchining coinini qo'lda qo'shishi/ayirishi mumkin (Foydalanuvchilar → 🪙).
- Vaqt zonasi: Toshkent (UTC+5). Boshqa zona uchun Render'da `TZ_OFFSET_MIN` (daqiqa) o'zgaruvchisini bering.
- Yangilashda `database.sql` ni qayta ishga tushirish kifoya: avvalgi natijalar uchun coin bir martalik hisoblab qo'yiladi.

## Premium (to'lov)

- **Free** foydalanuvchi testlardan coin olmaydi (Challenge'dan ham coin olmaydi). **Premium** testlarning birinchi urinishida har to'g'ri javob uchun coin oladi.
- Har bir test uchun coin miqdori admin tomonidan belgilanadi: Test sozlamalarida "Har to'g'ri javob uchun 🪙" (0 = coin yo'q).
- To'lov hozircha qo'lda: talaba kartaga o'tkazadi, chek/skrinshotni Telegramga yuboradi va "To'lov qildim" tugmasini bosadi. Admin → 👑 Premium bo'limida so'rovni tasdiqlaydi, shunda Premium (standart 30 kun) yoqiladi. Muddat mavjud Premium ustiga qo'shiladi.
- Admin → 👑 Premium → Sozlamalar: narx, muddat, karta raqami, karta egasi, Telegram username va izoh. Foydalanuvchilar sahifasidagi 👑 tugmasi orqali istalgan kishiga qo'lda muddat berish yoki 0 kun bilan Premium'ni o'chirish mumkin.
- Free tarifdagi foydalanuvchi testni Premium'dan oldin topshirgan bo'lsa, o'sha testning coini keyin berilmaydi (coin faqat Premium paytidagi birinchi urinishga emas, testning umumiy birinchi urinishiga bog'liq).

## Word / PDF / matndan import

Admin panel → Fanlar → fanning **Testlar** → test → **Savollar** → **📥 Import (Word / PDF / matn)**.

1. `.docx`, `.pdf` yoki `.txt` fayl yuklaysiz (yoki matnni joylaysiz) → **Tahlil qilish**.
2. **Hamma savollar o'qiladi.** Javobi topilmaganlari qizil bilan ajratiladi, ularga to'g'ri javobni o'zingiz belgilaysiz (matnlarni shu yerning o'zida tahrirlash, savol/variantni o'chirish mumkin).
3. **Bazaga qo'shish** — javobi belgilanganlar testga qo'shiladi.

O'qiladigan belgilar:

```
1. O'zbekiston poytaxti qaysi shahar?     (raqam bo'lmasa ham bo'ladi)
A) Samarqand                               (A) / A. / a)  — bir qatorda ham: A) 3 B) 4 C) 5
B) Toshkent
C) Buxoro
Javob: B                                   (yoki: To'g'ri javob: B / Answer: B)
Izoh: ixtiyoriy tushuntirish
```

To'g'ri javobni aniqlash usullari (qaysi biri bo'lsa, o'qiladi):
- `Javob: B` qatori;
- variant oldiga `*` yoki `+` (`*B) Toshkent`);
- Word'da to'g'ri variant **qalin** (bold) yozilgan bo'lsa;
- hujjat oxiridagi kalit: `Javoblar: 1-B 2-A 3-C` (yoki `1-B`, `2. A` qatorlari).

Cheklovlar: skaner qilingan (rasm) PDF'dan matn o'qib bo'lmaydi; Word'ning avtomatik raqamlashi (1., A)) ba'zan matn sifatida chiqmaydi — shunda matnni Word'dan nusxalab "matn" maydoniga joylang; eski `.doc` ni `.docx` qilib saqlang. Rang bilan belgilangan javoblar o'qilmaydi (qo'lda belgilaysiz).

## Xavfsizlik

- Parollar `bcrypt` bilan, sessiya `httpOnly` cookie'dagi JWT'da; login/ro'yxatdan o'tishga urinishlar cheklangan.
- To'g'ri javoblar test paytida talabaga yuborilmaydi — baholash faqat serverda.
- Barcha jadvallarda RLS yoqilgan (anon kalit bilan bazaga kirib bo'lmaydi), server `service_role` bilan ishlaydi.

> Render'ning bepul rejasi 15 daqiqa harakatsizlikdan keyin uxlaydi — birinchi so'rov ~30 soniya kechikishi mumkin.

## 🔤 So'z topish (mini o'yin)
- Kuniga 1 ta so'z (4–5 harf; `sh`, `ch`, `o'`, `g'` — bitta harf), 6 urinish, Wordle uslubida. Mavzu (kategoriya) tepada ko'rsatiladi.
- Javob serverda; o'yin tugaguncha mijozga yuborilmaydi. Premium yutsa `7 − urinishlar` 🪙, Free coin olmaydi. Coin reytingga kiradi.
- So'zlar: `lib/wordlist.js` (≈270 ta, qo'lda tuzilgan) — birinchi so'rovda `word_words` jadvaliga yoziladi. Admin → «🔤 So'zlar» orqali qo'shish/ko'p qo'shish/faolsizlantirish.
- **database.sql ni qayta ishga tushiring** (yangi jadvallar + coin turi `game`). Test: `npm test`.

## ⚡ Tez hisoblash (mini o'yin)
- 60 soniya, 4 variantli misollar (qo'shish, ayirish, ko'paytirish, bo'lish), qiyinlik oshib boradi. To'g'ri +1 (5 ketma-ketdan keyin +2), xato −1.
- Savollar serverda `seed` dan hosil qilinadi, to'g'ri javob mijozga yuborilmaydi; ball va vaqt serverda tekshiriladi.
- Coin: faqat Premium, kunning birinchi o'yini: 10+ ball = 1, 20+ = 2, 30+ = 4, 40+ = 6 🪙. Free o'ynaydi, coin yo'q. Haftalik ball reytingi hamma uchun.
- O'yinlardan (So'z topish + Tez hisoblash) oylik coin chegarasi: 150 🪙 (`GAME_MONTH_CAP` muhit o'zgaruvchisi bilan o'zgartiriladi).
- **database.sql ni qayta ishga tushiring** (yangi `math_games` jadvali).

## 🖼 Rasmli savollar
- Admin savol tahrirlovchisida savolga va har bir variantga rasm biriktiriladi (matn bilan birga yoki rasmning o'zi). Rasm brauzerda 900px gacha kichraytirilib, `question_images` jadvaliga saqlanadi va `/api/qimg/:id` orqali (faqat kirgan foydalanuvchilarga) beriladi.
- Variantlar aralashganda rasm o'z varianti bilan birga yuradi. Natija sahifasi, Challenge va Challenge'ga avto-tanlash ham rasmni saqlaydi.
- Word/PDF eksportda rasmli variant `(rasm)` deb yoziladi (rasmning o'zi eksportga kiritilmaydi). Import tahlil oynasida har bir savol va variantga rasm qo‘shiladi (tugma yoki Ctrl+V); Word/PDF faylning o‘zidagi rasmlar avtomatik o‘qilmaydi.
- Admin → test sahifasida «🧹 Rasmlarni tozalash» ishlatilmayotgan rasmlarni o'chiradi.
- **database.sql ni qayta ishga tushiring.**

## 🚗 Prava (YHQ) bo'limi
- **Biletlar:** har bir bilet — `tests` jadvalida `kind='bilet'` bilan saqlanadigan oddiy test (20 ta savol). Admin → «🚗 Prava» → «65 ta bilet yaratish», keyin har bir biletga savollarni qo'lda yoki import (Word/PDF/matn) bilan qo'shadi; savol va variantlarga rasm biriktiriladi. Savolsiz biletlar talabalarga ko'rinmaydi.
- **Marafon:** barcha biletlardagi savollar tartib bilan; progress saqlanadi, davom ettiriladi.
- **Real imtihon:** barcha savollardan tasodifiy 20 ta, 20 daqiqa, ko'pi bilan 2 xato (`PRAVA_REAL_COUNT`, `PRAVA_REAL_MINUTES`, `PRAVA_MAX_WRONG` muhit o'zgaruvchilari bilan o'zgartiriladi). Vaqt serverda hisoblanadi; javobsiz savol xato sanaladi.
- Javob berilishi bilan to'g'ri/noto'g'ri va izoh ko'rsatiladi (to'g'ri javob javobdan oldin mijozga yuborilmaydi). F1–F4 yoki 1–4 tugmalari, ←/→, shrift o'lchami (A−/A+).
- **database.sql ni qayta ishga tushiring** (yangi `prava_sessions` jadvali, `tests.kind/number`, `questions.seq`).

## 🎡 Omad g'ildiragi, ⚔️ Duel, 🏆 Haftalik turnir

**Omad g'ildiragi** (`#/wheel`) — kuniga 1 marta. Yutuqni server tanlaydi (+1/+2/+3/+5/+10 🪙, "Omad yo'q", "👑 1 kun Premium"). Tanga faqat Premium'ga (oylik o'yin limiti ichida); "1 kun Premium" hamma uchun.

**Duel** (`#/duel`) — havola orqali 1 ga 1, 10 ta savol, javoblar serverda tekshiriladi. G'olib Premium bo'lsa +3 🪙 (kuniga 3 marta, bir raqibdan 24 soatda 1 marta). Kutish muddati 30 daqiqa, o'yin vaqti 5 daqiqa.

**Haftalik turnir** (`#/tournament`) — admin "🏆 Turnir" bo'limida yaratadi (sanalar, vaqt, sovrin matni, 1/2/3-o'rin uchun 🪙). Savollar yashirin testda saqlanadi: "Savollar" tugmasi orqali oddiy test sahifasida qo'shiladi (import, rasm ham ishlaydi). Har kim 1 urinish; ball, teng bo'lsa tezlik bo'yicha reyting. Tugash sanasidan keyin g'oliblar avtomatik hisoblanadi (Premium g'oliblarga tanga, hammaga bildirishnoma). Turnir tangasi reytingga kirmaydi.

Yangi jadvallar `database.sql` ichida — uni Supabase'da qayta ishga tushiring. Sinov: `node test/social.js`.

## 🪙 ZiyoCoin
Tanga nomi **ZiyoCoin**. Belgi: `public/coin.svg` (PNG: `public/coin.png`). Ilovadagi 🪙 belgisi avtomatik shu rasm bilan almashtiriladi (`coinify` funksiyasi, `public/app.js`).

## ❌⭕ XO
`#/xo` — uch rejim: **Bot bilan** (brauzerda, 3 daraja: oson/o'rta/qiyin — qiyin daraja yutilmaydi), **Tasodifiy raqib** (online, avtomatik juftlash) va **Do'st bilan** (havola/kod). Yurishlar, navbat va g'alaba serverda tekshiriladi; bir yurish uchun 45 soniya, o'tsa texnik mag'lubiyat. Qayta o'ynash tugmasi bor. XO uchun ZiyoCoin berilmaydi (suiiste'mol oldini olish). Sinov: `node test/xo.js`. Yangi jadval: `xo_games` (`database.sql`).
