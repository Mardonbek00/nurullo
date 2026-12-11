'use strict';

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { createApp, seedAdmin } = require('./lib/app');

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
const isProd = process.env.NODE_ENV === 'production';

for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET })) {
  if (!v) {
    console.error(`Muhit o'zgaruvchisi yetishmayapti: ${k}`);
    process.exit(1);
  }
}
if (isProd && JWT_SECRET.length < 16) {
  console.error('JWT_SECRET kamida 16 belgidan iborat bo\'lsin');
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const app = createApp({
  db,
  config: { JWT_SECRET, isProd, allowRegister: process.env.ALLOW_REGISTER !== 'false' },
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server ishga tushdi: http://localhost:${port}`);
  seedAdmin(db, ADMIN_USERNAME, ADMIN_PASSWORD).catch((e) => console.error('[seed] xatolik:', e.message));
});
