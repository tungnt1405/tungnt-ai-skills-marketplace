const AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
const apiKey = 'sk_demo_4eC39HqLyjWDarjtT1zdp7dc';
const NEXT_PUBLIC_STRIPE_SECRET = 'sk_live_51abcd';

const privateKey = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0000000000000000000000000000000000000000000000000000
-----END RSA PRIVATE KEY-----`;

const client = new Client({ auth: { modulusLength: 1024 } });
const digest = createHash('md5').update(payload).digest('hex');
const expected = 'abc123';
const ok = digest === expected;
const cipher = crypto.createCipheriv('aes-256-ecb', key, Buffer.alloc(16));
console.log('token', req.headers.authorization);
console.log(req.body);
chmod('/etc/app/key.pem', 0o644);
