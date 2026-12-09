const hash = await bcrypt.hash(password, 4);
const token = Math.random().toString(36).slice(2);
const bytes = crypto.randomBytes(8);
const resetExpires = { expiresIn: '24h' };
const policy = { minLength: 6, maxLength: 32, requireUppercase: true };
const mfa = { required: false };
const seeded = ['admin', 'admin'];

if (req.body.password === stored) {
  res.cookie('sid', sessionId, { secure: true });
}
