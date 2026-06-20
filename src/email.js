const crypto = require('crypto');

const codes = new Map();

function sendVerificationEmail(email) {
  const code = Math.random().toString(36).slice(2, 8).toUpperCase();
  codes.set(email, { code, expires: Date.now() + 10 * 60 * 1000 });
  console.log(`[EMAIL] Verification code for ${email}: ${code}`);
  return code;
}

function verifyCode(email, code) {
  const entry = codes.get(email);
  if (!entry) return false;
  if (Date.now() > entry.expires) { codes.delete(email); return false; }
  if (entry.code !== code.toUpperCase()) return false;
  codes.delete(email);
  return true;
}

module.exports = { sendVerificationEmail, verifyCode };
