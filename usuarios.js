// Usuários: perfil, presença, sugestões e bloqueio. Não guarda IP.
const crypto = require('crypto');
module.exports = (app, db, { soAdmin, soLiberado, ehAdmin, sessao }) => {
  const us = db.collection('usuarios'), bloq = db.collection('bloqueados'), sug = db.collection('sugestoes');
  us.updateMany({ status: 'Aguardando' }, { $set: { status: 'Liberado' } }).catch(() => {}); // quem esperava entra
  const dia = () => new Date(Date.now() - 108e5).toISOString().slice(0, 10);
  const cod = () => crypto.randomBytes(5).toString('hex');
  const eu = async req => { const s = !ehAdmin(req) && sessao(req, 'usr'); return s ? us.findOne({ _id: s.email }) : null; };
  const rota = (m, url, guarda, f) => app[m](url, guarda, async (req, res) => { try { res.json(await f(req) || { ok: true }); } catch (e) { res.status(400).json({ erro: e.message }); } });
  const texto = (v, n) => String(v || '').trim().slice(0, n);
  app.get('/perfil.js', (req, res) => res.sendFile('perfil.js', { root: __dirname }));
  app.get('/usuarios', soAdmin, (req, res) => res.sendFile('usuarios.html', { root: __dirname }));

  rota('get', '/api/perfil', soLiberado, async req => {
    const u = await eu(req);
    return u ? { nome: u.nome || '', foto: u.foto || '', interesses: u.interesses || [], formulario: !!u.formulario } : { admin: true };
  });
  rota('post', '/api/perfil', soLiberado, async req => {
    const u = await eu(req), b = req.body || {}, set = { formulario: true };
    if (!u) return;
    if (typeof b.nome === 'string') set.nome = texto(b.nome, 40);
    if (Array.isArray(b.interesses)) set.interesses = b.interesses.slice(0, 20).map(x => texto(x, 30));
    if (typeof b.foto === 'string' && (b.foto === '' || /^data:image\/jpeg;base64,[\w+/=]{1,20000}$/.test(b.foto))) set.foto = b.foto;
    await us.updateOne({ _id: u._id }, { $set: set });
  });
  // Sinal de vida a cada 30 s: online, o que lê e tempo de leitura
  rota('post', '/api/perfil/sinal', soLiberado, async req => {
    const u = await eu(req); if (!u) return;
    const agora = Date.now(), seg = u.lendo ? Math.min(45, Math.round((agora - (u.ultimoAcesso || agora)) / 1000)) : 0;
    await us.updateOne({ _id: u._id }, { $set: { ultimoAcesso: agora, lendo: texto(req.body?.lendo, 120), tempoTotal: (u.tempoTotal || 0) + seg, dia: dia(), tempoDia: (u.dia === dia() ? u.tempoDia || 0 : 0) + seg } });
  });
  rota('post', '/api/sugestao', soLiberado, async req => {
    const u = await eu(req), t = texto(req.body?.texto, 600);
    if (!u || t.length < 3) throw new Error('Escreva sua sugestão.');
    if ((await sug.countDocuments({ email: u._id, quando: { $gt: Date.now() - 36e5 } })) >= 3) throw new Error('Recebemos suas mensagens! Tente de novo daqui a pouco. 😊');
    await sug.insertOne({ _id: cod(), email: u._id, nome: u.nome || '', texto: t, quando: Date.now(), status: 'nova' });
  });

  rota('get', '/api/usuarios', soAdmin, async () => {
    const lista = await us.find({}, { projection: { hash: 0 } }).toArray();
    for (const u of lista) if (!u.cod) await us.updateOne({ _id: u._id }, { $set: { cod: u.cod = cod() } });
    return {
      usuarios: lista.map(u => ({ cod: u.cod, email: u._id, nome: u.nome || '', foto: u.foto || '', interesses: u.interesses || [], criado: u.criado, visto: u.ultimoAcesso,
        online: Date.now() - (u.ultimoAcesso || 0) < 3e5, lendo: u.lendo || '', total: u.tempoTotal || 0, hoje: u.dia === dia() ? u.tempoDia || 0 : 0, novo: u.criadoDia === dia() })),
      sugestoes: (await sug.find({}).toArray()).sort((a, b) => b.quando - a.quando),
      bloqueados: (await bloq.find({}).toArray()).map(x => x._id),
    };
  });
  rota('post', '/api/usuarios/:cod/:acao', soAdmin, async req => {
    const u = await us.findOne({ cod: req.params.cod }); if (!u) throw new Error('Usuário não encontrado.');
    if (req.params.acao === 'bloquear') await bloq.updateOne({ _id: u._id }, { $set: { quando: Date.now() } }, { upsert: true });
    await us.deleteOne({ _id: u._id });
  });
  rota('post', '/api/desbloquear', soAdmin, async req => { await bloq.deleteOne({ _id: String(req.body?.email) }); });
  rota('post', '/api/sugestoes/:id/:acao', soAdmin, async req => {
    if (req.params.acao === 'aprovar') await sug.updateOne({ _id: req.params.id }, { $set: { status: 'aprovada' } });
    else await sug.deleteOne({ _id: req.params.id });
  });
};
