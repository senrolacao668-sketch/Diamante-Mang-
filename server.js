const express = require('express'), bcrypt = require('bcryptjs'), crypto = require('crypto');
const { MongoClient, ObjectId } = require('mongodb');
const { MONGODB_URI, ADMIN_EMAIL, ADMIN_SENHA, SESSION_SECRET, PORT = 3000 } = process.env;
if (!MONGODB_URI || !ADMIN_SENHA || !SESSION_SECRET) {
  console.error('Faltam variáveis: MONGODB_URI, ADMIN_SENHA, SESSION_SECRET'); process.exit(1);
}
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
let conteudos, usuarios;

// Sessão: cookie assinado, válido por 7 dias
const assinar = t => crypto.createHmac('sha256', SESSION_SECRET + ADMIN_SENHA).update(t).digest('base64url');
const igual = (a, b) => crypto.timingSafeEqual(Buffer.from(assinar(a)), Buffer.from(assinar(b)));
function entrar(res, nome, dados) {
  const t = Buffer.from(JSON.stringify({ ...dados, exp: Date.now() + 6048e5 })).toString('base64url');
  res.cookie(nome, `${t}.${assinar(t)}`, { httpOnly: true, sameSite: 'lax', secure: !!process.env.RENDER, maxAge: 6048e5 });
}
function sessao(req, nome) {
  const c = (req.headers.cookie || '').split('; ').find(x => x.startsWith(nome + '='));
  const [t, a] = c ? c.slice(nome.length + 1).split('.') : [];
  if (!t || !a || !igual(a, assinar(t))) return null;
  const d = JSON.parse(Buffer.from(t, 'base64url'));
  return d.exp > Date.now() ? d : null;
}
const ehAdmin = req => !!sessao(req, 'adm');
async function ehLiberado(req) {
  if (ehAdmin(req)) return true;
  const s = sessao(req, 'usr');
  return !!s && !!(await usuarios.findOne({ _id: s.email, status: 'Liberado' }));
}
const soAdmin = (req, res, next) => ehAdmin(req) ? next() : res.status(401).json({ erro: 'Entre como administrador.' });
const soLiberado = async (req, res, next) => await ehLiberado(req) ? next() : res.status(401).json({ erro: 'Faça login.' });

// Limite: 10 tentativas a cada 15 minutos por aparelho/rede
const tentativas = new Map();
function limite(req, res, next) {
  let t = tentativas.get(req.ip);
  if (!t || t.ate < Date.now()) tentativas.set(req.ip, t = { n: 0, ate: Date.now() + 9e5 });
  if (++t.n > 10) return res.status(429).json({ erro: 'Muitas tentativas. Espere 15 minutos.' });
  next();
}

// Telas (só os arquivos listados são públicos)
const arq = nome => (req, res) => res.sendFile(nome, { root: __dirname });
app.use('/img', express.static(__dirname + '/img'));
for (const f of ['style.css', 'botoes.js', 'biblioteca.css', 'biblioteca.js', 'admin.css', 'admin.js', 'entrada-admin.js'])
  app.get('/' + f, arq(f));
app.get(['/', '/index.html'], arq('index.html'));
app.get('/biblioteca.html', async (req, res) => await ehLiberado(req) ? arq('biblioteca.html')(req, res) : res.redirect('/'));
app.get(['/admin', '/admin.html'], (req, res) => arq(ehAdmin(req) ? 'admin.html' : 'entrada-admin.html')(req, res));

// Administrador e usuários
app.post('/api/admin/entrar', limite, (req, res) => {
  if (!igual(String(req.body?.senha || ''), ADMIN_SENHA)) return res.status(401).json({ erro: 'Senha incorreta.' });
  entrar(res, 'adm', {}); res.json({ ok: true });
});
const credenciais = req => ({ email: String(req.body?.email || '').trim().toLowerCase(), senha: String(req.body?.senha || '') });
app.post('/api/cadastro', limite, async (req, res) => {
  const { email, senha } = credenciais(req);
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return res.status(400).json({ erro: 'E-mail inválido.' });
  if (senha.length < 6 || senha.length > 72) return res.status(400).json({ erro: 'A senha precisa ter de 6 a 72 caracteres.' });
  if (ADMIN_EMAIL && email === ADMIN_EMAIL.trim().toLowerCase()) return res.status(409).json({ erro: 'Este e-mail é do administrador. Use o botão ENTRAR.' });
  try { await usuarios.insertOne({ _id: email, hash: await bcrypt.hash(senha, 10), status: 'Aguardando' }); }
  catch (e) { if (e.code === 11000) return res.status(409).json({ erro: 'Este e-mail já fez um pedido.' }); throw e; }
  res.json({ ok: true });
});
app.get('/api/eu', (req, res) => res.json({ admin: ehAdmin(req) }));
app.post('/api/entrar', limite, async (req, res) => {
  const { email, senha } = credenciais(req);
  // Administrador: um login só, com acesso às três abas
  if (ADMIN_EMAIL && email === ADMIN_EMAIL.trim().toLowerCase() && igual(senha, ADMIN_SENHA)) {
    entrar(res, 'adm', {}); entrar(res, 'usr', { email, admin: true });
    return res.json({ ok: true, admin: true });
  }
  const u = await usuarios.findOne({ _id: email });
  if (!u || !(await bcrypt.compare(senha, u.hash))) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
  if (u.status !== 'Liberado') return res.status(403).json({ erro: u.status === 'Rejeitado' ? 'Acesso não aprovado.' : 'Aguarde a aprovação do administrador.' });
  entrar(res, 'usr', { email }); res.json({ ok: true });
});
app.get('/api/pedidos', soAdmin, async (req, res) =>
  res.json((await usuarios.find({}, { projection: { hash: 0 } }).toArray()).map(u => ({ email: u._id, status: u.status }))));
app.patch('/api/pedidos/:email', soAdmin, async (req, res) => {
  const status = req.body?.status;
  if (!['Liberado', 'Rejeitado'].includes(status)) return res.sendStatus(400);
  await usuarios.updateOne({ _id: req.params.email }, { $set: { status } }); res.json({ ok: true });
});

// Conteúdos
const saida = ({ _id, temCapa, versao, capaDados, ...c }) => ({ ...c, id: String(_id), capa: temCapa ? `/api/capa/${_id}?v=${versao}` : '' });
const listar = filtro => conteudos.find(filtro, { projection: { capaDados: 0 } }).sort({ _id: -1 }).toArray();
const id = req => ObjectId.isValid(req.params.id) ? new ObjectId(req.params.id) : null;
function montar(b = {}) {
  const c = {};
  for (const k of ['link', 'titulo', 'descricao', 'categoria', 'idioma', 'status']) c[k] = String(b[k] || '').trim().slice(0, 2000);
  if (!/^https?:\/\/\S+$/i.test(c.link)) return null;
  c.status = c.status === 'Publicado' ? 'Publicado' : 'Aguardando confirmação';
  c.titulo ||= 'Sem título';
  if (/^data:image\/jpeg;base64,/.test(b.capa)) Object.assign(c, { capaDados: b.capa.split(',')[1], temCapa: true, versao: Date.now() });
  return c;
}
app.get('/api/conteudos', soLiberado, async (req, res) => res.json((await listar({ status: 'Publicado' })).map(saida)));
app.get('/api/admin/conteudos', soAdmin, async (req, res) => res.json((await listar({})).map(saida)));
app.post('/api/admin/conteudos', soAdmin, async (req, res) => {
  const c = montar(req.body);
  if (!c) return res.status(400).json({ erro: 'Link inválido.' });
  await conteudos.insertOne(c); res.json({ ok: true });
});
app.put('/api/admin/conteudos/:id', soAdmin, async (req, res) => {
  const c = montar(req.body), _id = id(req);
  if (!c || !_id) return res.status(400).json({ erro: 'Dados inválidos.' });
  await conteudos.updateOne({ _id }, { $set: c }); res.json({ ok: true });
});
app.delete('/api/admin/conteudos/:id', soAdmin, async (req, res) => {
  const _id = id(req);
  if (_id) await conteudos.deleteOne({ _id });
  res.json({ ok: true });
});
app.get('/api/capa/:id', soLiberado, async (req, res) => {
  const c = id(req) && await conteudos.findOne({ _id: id(req) });
  if (!c?.capaDados) return res.sendStatus(404);
  res.set('Cache-Control', 'private, max-age=31536000').type('jpg').send(Buffer.from(c.capaDados, 'base64'));
});

new MongoClient(MONGODB_URI).connect().then(cliente => {
  const db = cliente.db('diamante');
  conteudos = db.collection('conteudos'); usuarios = db.collection('usuarios');
  app.listen(PORT, () => console.log('Diamante Mangá na porta ' + PORT));
}).catch(e => { console.error('Erro no MongoDB:', e.message); process.exit(1); });
