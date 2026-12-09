import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

const hash = await argon2.hash(password, {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
});
const token = randomBytes(32).toString('base64url');
const resetExpires = { expiresIn: '15m' };
const policy = { minLength: 15, maxLength: 128 };
const mfa = { required: true };

if (await argon2.verify(stored, password)) {
  res.cookie('sid', sessionId, { httpOnly: true, secure: true, sameSite: 'lax' });
}
