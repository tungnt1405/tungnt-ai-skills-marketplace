import express from 'express';
import rateLimit from 'express-rate-limit';

const app = express();
const limiter = rateLimit({ windowMs: 60_000, max: 5 });

app.post('/login', limiter, async (req, res) => {
  const email = String(req.body.email ?? '').slice(0, 200);
  const user = await db.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(req.body.password, user.passwordHash);
  res.cookie('sid', await issueSession(user), { httpOnly: true, secure: true, sameSite: 'lax' });
  res.json({ ok });
});

app.get('/items/:id', async (req, res) => {
  const item = await db.item.findFirst({
    where: { id: req.params.id, tenantId: req.user.tenantId },
  });
  res.json(item);
});

app.post('/items', express.json({ limit: '16kb' }), async (req, res) => {
  const name = String(req.body.name ?? '').slice(0, 120);
  await db.query('INSERT INTO items (name, tenant_id) VALUES ($1, $2)', [name, req.user.tenantId]);
  res.status(201).json({ ok: true });
});
