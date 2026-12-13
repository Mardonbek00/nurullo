'use strict';
// Qo'lda/brauzerda sinash uchun: soxta baza bilan serverni 3100-portda ishga tushiradi.
const { makeDb } = require('./mockdb');
const { createApp, seedAdmin } = require('../lib/app');
(async () => {
  const db = makeDb();
  await seedAdmin(db, 'admin', 'adminpass');
  createApp({ db, config: { JWT_SECRET: 'ui-test-secret-123456', isProd: false } }).listen(3100, () => console.log('UI server: http://localhost:3100'));
})();
