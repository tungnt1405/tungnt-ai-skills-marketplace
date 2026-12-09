import { createHmac, timingSafeEqual } from 'node:crypto';

const apiKey = process.env.PAYMENT_API_KEY;
const expected = createHmac('sha256', apiKey).update(payload).digest();
const actual = Buffer.from(signature, 'hex');
const ok = actual.length === expected.length && timingSafeEqual(actual, expected);
const cipher = createCipheriv('aes-256-gcm', key, nonce);

logger.info('payment authorized', { requestId: req.id });
