const express = require('express'), bcrypt = require('bcryptjs'), crypto = require('crypto');
const { MongoClient, ObjectId } = require('mongodb');
const { MONGODB_URI, ADMIN_EMAIL, ADMIN_SENHA, SESSION_SECRET, PORT = 3000 } = process.env;
if (!MONGODB_URI || !ADMIN_SENHA || !SESSION_SECRET) {
  console.error('Faltam variáveis: MONGODB_URI, ADMIN_SENHA, SESSION_SECRET'); process.exit(1);
}
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
const robo = require('./robo');
const narracao = require('./narracao');
const { Readable } = require('stream'), { pipeline } = require('stream/promises');
let conteudos, usuarios, bloqueados, lixeira;
const hora = { de: 0, n: 0 };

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
const icones = require('./icones');
for (const n of ['512', '192'])
  app.get(`/img/icon-${n}.png`, (req, res) =>
    res.set('Cache-Control', 'public, max-age=31536000').type('jpg').send(Buffer.from(icones[n], 'base64')));
for (const f of ['style.css', 'botoes.js', 'biblioteca.css', 'biblioteca.js', 'leitor-texto.js', 'admin.css', 'admin.js', 'entrada-admin.js', 'manifest.json', 'sw.js'])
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
  if (await bloqueados?.findOne({ _id: email })) return res.status(403).json({ erro: 'Este e-mail não pode ser usado.' });
  if (Date.now() - hora.de > 36e5) Object.assign(hora, { de: Date.now(), n: 0 });
  if (hora.n >= 30) return res.status(429).json({ erro: 'Muitos cadastros agora. Tente daqui a pouco.' });
  hora.n++;
  try { await usuarios.insertOne({ _id: email, hash: await bcrypt.hash(senha, 10), status: 'Liberado', criado: Date.now(), criadoDia: new Date(Date.now() - 108e5).toISOString().slice(0, 10) }); }
  catch (e) { if (e.code === 11000) return res.status(409).json({ erro: 'Este e-mail já tem conta. Use o botão ENTRAR.' }); throw e; }
  entrar(res, 'usr', { email }); res.json({ ok: true }); // entra na hora
});
app.use('/api/narracao', soLiberado, narracao); // só quem fez login
app.post('/api/sair', (req, res) => { res.clearCookie('adm'); res.clearCookie('usr'); res.json({ ok: true }); });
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
const saida = ({ _id, temCapa, versao, capaDados, ...c }) => ({ ...c, id: String(_id), capa: temCapa ? `/api/capa/${_id}?v=${versao}` : (c.capaUrl || '') });
const listar = filtro => conteudos.find(filtro, { projection: { capaDados: 0 } }).sort({ _id: -1 }).toArray();
const id = req => ObjectId.isValid(req.params.id) ? new ObjectId(req.params.id) : null;
function montar(b = {}) {
  const c = {};
  for (const k of ['link', 'titulo', 'descricao', 'categoria', 'idioma', 'status']) c[k] = String(b[k] || '').trim().slice(0, 2000);
  if (!/^https?:\/\/\S+$/i.test(c.link)) return null;
  c.status = c.status === 'Publicado' ? 'Publicado' : 'Aguardando confirmação';
  c.titulo ||= 'Sem título';
  if (/^data:image\/(jpeg|png);base64,/.test(b.capa)) Object.assign(c, { capaDados: b.capa.split(',')[1], temCapa: true, versao: Date.now() });
  if (/^https:\/\//.test(b.capaUrl || '')) c.capaUrl = String(b.capaUrl).slice(0, 1000);
  c.textoColado = String(b.textoColado || '').slice(0, 8000);
  c.ano = Number(b.ano) || null; c.autor = String(b.autor || '').slice(0, 200);
  if (b.robo && typeof b.robo === 'object') c.robo = b.robo;
  if (Array.isArray(b.capitulos) && b.capitulos.length) c.capitulos = b.capitulos.filter(x => /^[\w-]+$/.test(x?.id)).slice(0, 1000).map(x => ({ id: x.id, nome: String(x.nome || '').slice(0, 200) }));
  return c;
}

app.post('/api/admin/robo/analisar', soAdmin, async (req, res) => {
  const texto = String(req.body?.texto || '').slice(0, 8000);
  const links = robo.extrairLinks(texto);
  if (!links.length) return res.json({ itens: [] });
  const itens = [];
  for (const link of links.slice(0, 5))
    itens.push({ link, ...(await robo.analisar({ link, textoColado: req.body?.lote ? '' : texto, contexto: String(req.body?.contexto || '').slice(0, 200), atual: req.body?.atual || {}, limpo: req.body?.limpo || null })) });
  res.json({ itens });
});
app.post('/api/admin/robo/lote', soAdmin, async (req, res) => {
  try { res.json({ ...await robo.obrasDaPasta(String(req.body?.link || '').trim()), msg: robo.lerMensagem(String(req.body?.texto || '').slice(0, 8000)) }); }
  catch (e) { res.status(400).json({ erro: e.message }); }
});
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
  // Nada apagado direto: vai para a lixeira por 3 dias
  const c = _id && await conteudos.findOne({ _id });
  if (c) {
    await lixeira.deleteOne({ _id });
    await lixeira.insertOne({ _id, doc: c, titulo: c.titulo, manual: true, apagadoEm: new Date() });
    await conteudos.deleteOne({ _id });
  }
  res.json({ ok: true });
});
app.get('/api/capa/:id', soLiberado, async (req, res) => {
  const c = id(req) && await conteudos.findOne({ _id: id(req) });
  if (!c?.capaDados) return res.sendStatus(404);
  res.set('Cache-Control', 'private, max-age=31536000').type(c.capaDados.startsWith('iVBOR') ? 'png' : 'jpg').send(Buffer.from(c.capaDados, 'base64'));
});

// ===== LEITOR: pasta vira capítulos, EPUB passa direto (sem guardar na memória) =====
const CHAVE = process.env.DRIVE_API_KEY, MAX_EPUB = 60 * 1024 * 1024;
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const drive = (caminho, q = {}) => fetch(`${DRIVE}${caminho}?${new URLSearchParams({ ...q, key: CHAVE })}`, { signal: AbortSignal.timeout(60000) });
const idDrive = link => String(link).match(/drive\.google\.com\/(?:file\/d\/|drive\/(?:u\/\d+\/)?(?:mobile\/)?folders\/|open\?id=)([\w-]+)/)?.[1];
// Download do Drive: registra o erro real (sem a chave), tenta de novo só em limite passageiro e dá uma pausa
const errosDrive = [], pausas = new Map();
const AVISOS = {
  downloadQuotaExceeded: 'O Google atingiu o limite de downloads deste arquivo. Tente de novo em até 24 horas.',
  rateLimitExceeded: 'O Google pediu uma pausa. Tente de novo em um minuto.',
  userRateLimitExceeded: 'O Google pediu uma pausa. Tente de novo em um minuto.',
  bloqueioAutomatico: 'O Google bloqueou o servidor por excesso de pedidos. Tente mais tarde.',
  cannotDownloadAbusiveFile: 'O Google marcou este arquivo como suspeito e não deixa baixar.',
  notFound: 'O Drive não achou o arquivo. Confira o compartilhamento do link.',
};
async function baixar(arquivo, faixa, signal) {
  const p = pausas.get('*') || pausas.get(arquivo);
  if (p && p.ate > Date.now()) return { erro: p.erro };
  for (let tentativa = 0; ; tentativa++) {
    const r = await fetch(`${DRIVE}/${arquivo}?${new URLSearchParams({ alt: 'media', supportsAllDrives: 'true', key: CHAVE })}`, { headers: faixa ? { Range: faixa } : {}, signal });
    if (r.ok) return { r };
    const corpo = await r.text().catch(() => '');
    let motivo = '', detalhe = corpo;
    try { const e = JSON.parse(corpo).error; motivo = e.errors?.[0]?.reason || e.status; detalhe = e.message; } catch {}
    if (/automated queries|\/sorry\//i.test(corpo)) motivo = 'bloqueioAutomatico';
    detalhe = String(detalhe).replaceAll(CHAVE, '***').replace(/<[^>]+>|\s+/g, ' ').slice(0, 200);
    const registro = { quando: new Date().toISOString(), status: r.status, motivo, detalhe, arquivo, faixa };
    console.error('DRIVE', JSON.stringify(registro));
    errosDrive.unshift(registro); errosDrive.length = Math.min(errosDrive.length, 20);
    const passageiro = /ratelimitexceeded/i.test(motivo) || [429, 500, 502, 503].includes(r.status) && motivo !== 'bloqueioAutomatico';
    if (passageiro && tentativa < 2) { await new Promise(ok => setTimeout(ok, 1000 * 3 ** tentativa)); continue; }
    const erro = AVISOS[motivo] || `O Drive não liberou o arquivo (código ${r.status}).`;
    const espera = motivo === 'downloadQuotaExceeded' ? 6e5 : motivo === 'bloqueioAutomatico' ? 3e5 : 3e4;
    if (pausas.size > 200) pausas.clear();
    pausas.set(motivo === 'bloqueioAutomatico' ? '*' : arquivo, { erro, ate: Date.now() + espera });
    return { erro };
  }
}
app.get('/api/drive-erros', soAdmin, (req, res) => res.json(errosDrive));
const tipoDe = f => f.mimeType === 'application/vnd.google-apps.folder' ? 'pasta'
  : f.mimeType === 'application/epub+zip' || /\.epub$/i.test(f.name) ? 'epub' : 'previa';
// Só abre o link do conteúdo publicado, ou um item que o próprio servidor listou (assinado)
async function alvo(req) {
  const _id = id(req), c = _id && await conteudos.findOne({ _id });
  if (!c || (c.status !== 'Publicado' && !ehAdmin(req))) return null;
  const { item, s } = req.query;
  if (!item) return idDrive(c.link);
  return /^[\w-]+$/.test(item) && s === assinar(`${_id}:${item}`) ? item : null;
}
async function metadados(arquivo) {
  const r = await drive('/' + arquivo, { fields: 'id,name,mimeType,size' });
  return r.ok ? r.json() : null;
}
app.get('/api/leitor/:id', soLiberado, async (req, res) => {
  if (!CHAVE) return res.status(503).json({ erro: 'Falta a DRIVE_API_KEY no Render.' });
  // Coleção juntada pelo robô: os capítulos vêm guardados no card
  if (!req.query.item && id(req)) {
    const c = await conteudos.findOne({ _id: id(req) });
    if (c?.capitulos?.length && (c.status === 'Publicado' || ehAdmin(req)))
      return res.json({ tipo: 'pasta', itens: c.capitulos.map(x => ({ nome: x.nome, item: x.id, s: assinar(`${req.params.id}:${x.id}`) })) });
  }
  const arquivo = await alvo(req), f = arquivo && await metadados(arquivo);
  if (!f) return res.status(404).json({ erro: 'Não consegui abrir. Confira se o link está como "Qualquer pessoa com o link".' });
  if (tipoDe(f) !== 'pasta') return res.json({ tipo: tipoDe(f), arquivo: f.id });
  const itens = []; let pageToken = '';
  do {
    const r = await drive('', { q: `'${f.id}' in parents and trashed=false`, orderBy: 'folder,name_natural', pageSize: 200, fields: 'nextPageToken,files(id,name,mimeType)', pageToken });
    if (!r.ok) return res.status(502).json({ erro: 'O Drive não listou a pasta. Tente de novo.' });
    const d = await r.json();
    itens.push(...d.files); pageToken = d.nextPageToken || '';
  } while (pageToken && itens.length < 1000);
  res.json({ tipo: 'pasta', itens: itens.map(i => ({ nome: i.name, item: i.id, s: assinar(`${req.params.id}:${i.id}`) })) });
});
let baixando = 0; // teto de downloads ao mesmo tempo
// PDF aos pedaços: o celular pede só a parte da página que vai ler; o Render só repassa
const MAX_PDF = 200 * 1024 * 1024, fichas = new Map();
let pdfAbertos = 0;
// Pedaços já buscados ficam na memória (até 40 MB): reabrir o livro não volta ao Drive
const pedacos = new Map(), MAX_PEDACOS = 40 * 1024 * 1024, MAX_PEDACO = 2 * 1024 * 1024;
let pedacosBytes = 0;
function guardarPedaco(chave, p) {
  if (pedacos.has(chave)) return;
  pedacos.set(chave, p); pedacosBytes += p.corpo.length;
  for (const [k, v] of pedacos) { // sai primeiro o que faz mais tempo que ninguém usa
    if (pedacosBytes <= MAX_PEDACOS) break;
    pedacos.delete(k); pedacosBytes -= v.corpo.length;
  }
}
app.get('/api/pdf/:id', soLiberado, async (req, res) => {
  const arquivo = CHAVE && await alvo(req);
  if (!arquivo) return res.sendStatus(404);
  let f = fichas.get(arquivo);
  if (!f || f.ate < Date.now()) {
    const m = await metadados(arquivo);
    if (!m) return res.sendStatus(404);
    if (fichas.size > 200) fichas.clear();
    fichas.set(arquivo, f = { ...m, ate: Date.now() + 6e5 });
  }
  if (f.mimeType !== 'application/pdf') return res.status(415).json({ erro: 'Este arquivo não é PDF.' });
  if (!(Number(f.size) <= MAX_PDF)) return res.status(413).json({ erro: 'PDF grande demais (limite de 200 MB).' });
  const faixa = /^bytes=\d+-\d*$/.test(req.headers.range || '') ? req.headers.range : null;
  const cabecalho = { 'Content-Type': 'application/pdf', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-transform' };
  const [, de, ate] = faixa?.match(/(\d+)-(\d*)/) || [];
  const pequeno = !!ate && ate - de < MAX_PEDACO, chave = `${f.id}:${f.size}:${faixa}`;
  const salvo = pequeno && pedacos.get(chave);
  if (salvo && salvo.ate > Date.now()) {
    pedacos.delete(chave); pedacos.set(chave, salvo);
    res.status(206).set({ ...cabecalho, 'Content-Length': salvo.corpo.length, 'Content-Range': salvo.faixa });
    return res.end(salvo.corpo);
  }
  if (salvo) { pedacos.delete(chave); pedacosBytes -= salvo.corpo.length; }
  if (pdfAbertos >= 12) return res.status(429).json({ erro: 'Servidor ocupado. Tente em instantes.' });
  const parar = new AbortController(), prazo = setTimeout(() => parar.abort(), 120000);
  res.on('close', () => parar.abort());
  pdfAbertos++;
  try {
    // Primeiro pedido do leitor: ele só quer saber o tamanho. Responde sem esperar o Drive
    if (!faixa) { res.status(200).set({ ...cabecalho, 'Content-Length': f.size }); res.flushHeaders(); }
    const { r, erro } = await baixar(f.id, faixa, parar.signal);
    if (erro) return res.headersSent ? res.destroy() : res.status(502).json({ erro });
    const parte = r.headers.get('content-range');
    if (!res.headersSent) {
      res.status(r.status).set({ ...cabecalho, 'Content-Length': r.headers.get('content-length') || (faixa ? undefined : f.size) });
      if (parte) res.set('Content-Range', parte);
    }
    if (pequeno && r.status === 206 && parte) {
      const corpo = Buffer.from(await r.arrayBuffer());
      guardarPedaco(chave, { corpo, faixa: parte, ate: Date.now() + 36e5 });
      return res.end(corpo);
    }
    await pipeline(Readable.fromWeb(r.body), res);
  } catch (e) {
    if (!res.headersSent && !res.destroyed) res.status(502).json({ erro: 'Falha ao ler o PDF.' }); else res.destroy();
  } finally { clearTimeout(prazo); pdfAbertos--; }
});

app.get('/api/epub/:id', soLiberado, async (req, res) => {
  const arquivo = CHAVE && await alvo(req), f = arquivo && await metadados(arquivo);
  if (!f || tipoDe(f) !== 'epub') return res.sendStatus(404);
  if (!(Number(f.size) <= MAX_EPUB)) return res.status(413).json({ erro: 'EPUB grande demais (limite de 60 MB).' });
  if (baixando >= 3) return res.status(429).json({ erro: 'Servidor ocupado. Tente em instantes.' });
  baixando++;
  try {
    const { r, erro } = await baixar(f.id, null, AbortSignal.timeout(120000));
    if (erro) return res.status(502).json({ erro });
    res.type('application/epub+zip');
    await pipeline(Readable.fromWeb(r.body), res);
  } catch (e) {
    console.error('EPUB:', e.message);
    if (!res.headersSent) res.status(502).json({ erro: 'Falha ao baixar o EPUB.' }); else res.destroy();
  } finally { baixando--; }
});

// ===== ROBÔ DA CAPA: cola o link, ele puxa título, descrição e capa =====
const limparTitulo = nome => String(nome || '')
  .replace(/\.(pdf|epub|mobi|cbz|cbr|txt|mp4|mkv)$/i, '')
  .replace(/\([^)]*(z-library|1lib|z-lib)[^)]*\)/gi, '')
  .replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
async function buscarLivro(titulo) {
  const r = await fetch('https://openlibrary.org/search.json?limit=5&fields=title,author_name,cover_i,first_publish_year,key&title=' + encodeURIComponent(titulo),
    { headers: { 'User-Agent': 'DiamanteManga/1.0' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  const d = (await r.json()).docs?.find(x => x.cover_i) || (await Promise.resolve(null));
  if (!d) return null;
  let descricao = [d.author_name?.[0], d.first_publish_year].filter(Boolean).join(' • ');
  try {
    const w = await fetch('https://openlibrary.org' + d.key + '.json', { signal: AbortSignal.timeout(15000) });
    const obra = w.ok && await w.json();
    const texto = typeof obra?.description === 'string' ? obra.description : obra?.description?.value;
    if (texto) descricao = texto.slice(0, 600);
  } catch {}
  return { titulo: d.title, descricao, capaUrl: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`, fonte: 'Open Library' };
}
async function buscarManga(titulo) {
  const r = await fetch('https://api.mangadex.org/manga?limit=5&includes[]=cover_art&title=' + encodeURIComponent(titulo),
    { headers: { 'User-Agent': 'DiamanteManga/1.0' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  const lista = (await r.json()).data || [];
  const m = lista.find(x => Object.values(x.attributes.title).some(t => t.toLowerCase() === titulo.toLowerCase())) || lista[0];
  if (!m) return null;
  const capaArt = m.relationships.find(x => x.type === 'cover_art');
  const nome = m.attributes.title.en || Object.values(m.attributes.title)[0];
  return { titulo: nome, descricao: (m.attributes.description.en || '').slice(0, 600),
    capaUrl: capaArt ? `https://uploads.mangadex.org/covers/${m.id}/${capaArt.attributes.fileName}.256.jpg` : '', fonte: 'MangaDex' };
}
app.post('/api/admin/puxar', soAdmin, async (req, res) => {
  const link = String(req.body?.link || ''), categoria = String(req.body?.categoria || '');
  const arquivo = idDrive(link);
  if (!arquivo || !CHAVE) return res.status(400).json({ erro: 'Cole um link do Google Drive primeiro.' });
  const f = await metadados(arquivo);
  if (!f) return res.status(404).json({ erro: 'Não consegui ler esse link. Confira se está como "Qualquer pessoa com o link".' });
  const titulo = limparTitulo(f.name);
  const ehManga = /mang|hq|anime/i.test(categoria);
  const achado = (ehManga ? await buscarManga(titulo).catch(() => null) : null)
    || await buscarLivro(titulo).catch(() => null)
    || (!ehManga ? await buscarManga(titulo).catch(() => null) : null);
  if (!achado) return res.json({ titulo, descricao: '', capa: '', fonte: 'nome do arquivo' });
  let capa = '';
  if (achado.capaUrl) {
    try {
      const img = await fetch(achado.capaUrl, { signal: AbortSignal.timeout(20000) });
      const bytes = Buffer.from(await img.arrayBuffer());
      if (img.ok && bytes.length < 1500000) capa = 'data:image/jpeg;base64,' + bytes.toString('base64');
    } catch {}
  }
  res.json({ titulo: achado.titulo || titulo, descricao: achado.descricao || '', capa, fonte: achado.fonte });
});

new MongoClient(MONGODB_URI).connect().then(cliente => {
  const db = cliente.db('diamante');
  conteudos = db.collection('conteudos'); usuarios = db.collection('usuarios'); lixeira = db.collection('lixeira');
  require('./visao')(app, db, { soLiberado, ehAdmin, alvo }); // visão dos balões
  require('./leitura')(app, db, { soAdmin, soLiberado, alvo, baixar }); // leitura para narração
  const lote = require('./lote')(app, db, { soAdmin, robo, montar });
  require('./saude')(app, db, { soAdmin, drive, baixar, robo, lote }); // robô 2: saúde da biblioteca
  require('./leve')(app, db, { soAdmin, soLiberado, saida }); // biblioteca em partes e Enviar 50
  bloqueados = db.collection('bloqueados');
  require('./capas')(app, db, { soAdmin }); // compressor de capas
  require('./usuarios')(app, db, { soAdmin, soLiberado, ehAdmin, sessao }); // usuários, perfil e sugestões
  app.listen(PORT, () => console.log('Diamante Mangá na porta ' + PORT));
}).catch(e => { console.error('Erro no MongoDB:', e.message); process.exit(1); });
