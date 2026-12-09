import express from 'express';
import { exec } from 'node:child_process';
import { createCipher } from 'node:crypto';

const app = express();

app.get('/files', (req, res) => {
  res.sendFile(path.join('/srv', req.query.name));
});

app.get('/user', async (req, res) => {
  const user = await db.findUnique({ where: { id: req.params.id } });
  res.json(user);
});

app.get('/proxy', async (req, res) => {
  const response = await fetch(req.query.url);
  res.send(await response.text());
});

app.post('/search', (req, res) => {
  db.query(`SELECT * FROM items WHERE name = '${req.body.name}'`);
});

app.get('/run', (req, res) => {
  exec('ping ' + req.query.host);
});

app.get('/render', (req, res) => {
  document.getElementById('out').innerHTML = req.query.html;
});

app.put('/eval', (req, res) => {
  res.json(eval(req.body.expression));
});

app.post('/login', async (req, res) => {
  if (req.body.password === stored) {
    res.cookie('sid', sessionId, { secure: true });
  }
});

app.get('/update', (req, res) => {
  const claims = jwt.verify(req.query.token, secret, { ignoreExpiration: true });
  const data = yaml.load(req.query.payload);
  res.json({ claims, data });
});

app.use((err, req, res, next) => {
  res.status(500).json({ error: err.stack });
});

try {
  rotate();
} catch (error) {}

const config = { debug: true, rejectUnauthorized: false };
const cipher = createCipher('aes-128-ecb', key);
console.log('password', req.body.password);
