# Test tizimi (Express + Supabase, Render'da deploy)

Login → fanlar → test → natija (bazaga saqlanadi) + admin panel (savollarni tahrirlash, Word/PDF eksport, natijalar, foydalanuvchilar).

## 1. Supabase

1. [supabase.com](https://supabase.com) da yangi loyiha oching.
2. **SQL Editor** → `schema.sql` ichidagi hammasini joylab **Run** bosing.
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

**Talaba:** ro'yxatdan o'tish/kirish, fanlar ro'yxati, taymerli test (savol navigatsiyasi, javoblar sahifa yangilansa ham saqlanadi, vaqt tugasa avtomatik yakunlanadi), natija va xatolar tahlili (izoh bilan), natijalar tarixi, fan bo'yicha top-10 reyting, parol almashtirish.

**Admin:**
- Boshqaruv: umumiy statistika, fanlar bo'yicha o'rtacha ball va o'tish foizi, so'nggi natijalar
- Fanlar: yaratish/tahrirlash/o'chirish; vaqt chegarasi, testdagi savollar soni (tasodifiy tanlanadi), o'tish bali, aralashtirish, javoblarni ko'rsatish, faol/yashirin
- Savollar: qo'shish, **tahrirlash**, o'chirish, qidirish (2–6 variant, izoh), **matndan ommaviy import**
- **Eksport:** test → Word (.docx) yoki PDF, javoblar kalitisiz yoki kalit bilan; natijalar → Excel uchun CSV
- Natijalar: fan/ism bo'yicha filtr, batafsil ko'rish, o'chirish
- Foydalanuvchilar: bloklash, admin qilish, parolni tiklash, o'chirish

## Import formati

Savollar orasida bo'sh qator:

```
1. O'zbekiston poytaxti qaysi shahar?
A) Samarqand
B) Toshkent
C) Buxoro
Javob: B
Izoh: ixtiyoriy tushuntirish
```

## Xavfsizlik

- Parollar `bcrypt` bilan, sessiya `httpOnly` cookie'dagi JWT'da; login/ro'yxatdan o'tishga urinishlar cheklangan.
- To'g'ri javoblar test paytida talabaga yuborilmaydi — baholash faqat serverda.
- Barcha jadvallarda RLS yoqilgan (anon kalit bilan bazaga kirib bo'lmaydi), server `service_role` bilan ishlaydi.

> Render'ning bepul rejasi 15 daqiqa harakatsizlikdan keyin uxlaydi — birinchi so'rov ~30 soniya kechikishi mumkin.
