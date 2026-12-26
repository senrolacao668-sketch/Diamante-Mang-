// Carregar pouco de cada vez: biblioteca em páginas, envio de 50 em 50 e contagem
const { ObjectId } = require('mongodb');
module.exports = (app, db, { soAdmin, soLiberado, saida }) => {
  const cont = db.collection('conteudos');
  const rota = (m, url, guarda, f) => app[m](url, guarda, async (req, res) => { try { res.json(await f(req)); } catch (e) { console.error(url, e.message); res.status(500).json({ erro: e.message }); } });
  rota('get', '/api/catalogo', soLiberado, async req => {
    const { q, cat, ids, pag } = req.query, filtro = { status: 'Publicado' };
    if (cat) filtro.categoria = String(cat);
    if (q) filtro.titulo = { $regex: String(q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    if (ids !== undefined) filtro._id = { $in: String(ids).split(',').filter(x => ObjectId.isValid(x)).slice(0, 500).map(x => new ObjectId(x)) };
    const itens = await cont.find(filtro, { projection: { capaDados: 0, textoColado: 0, robo: 0 } }).sort({ _id: -1 }).skip(Math.max(0, Number(pag) || 0) * 50).limit(50).toArray();
    return { itens: itens.map(saida), total: await cont.countDocuments(filtro) };
  });
  rota('get', '/api/contagem', soAdmin, async () => ({
    status: (await cont.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]).toArray()).map(x => `${x._id || 'sem status'}: ${x.n}`),
    lixeira: await db.collection('lixeira').countDocuments({}),
  }));
  require('./painel')(app, db, { soAdmin, rota }); // Saúde em partes e backup
  // ---- Peneira: capa + nome limpo + categoria. Descrição e ano não seguram o card ----
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nomeRuim = t => !norm(t) || /^(sem titulo|((epub\d*|pdf|mobi|cbz|e|ebook|\d+) ?)+)$/.test(norm(t)) || /https?:|www\.|\S@\S|\.(pdf|epub|mobi|cbz|cbr|docx?)\b|_{2,}/i.test(t);
  const faltas = c => [!c.temCapa && !c.capaUrl && 'sem capa', nomeRuim(c.titulo) && 'nome estranho', !c.categoria && 'sem categoria'].filter(Boolean);
  const CAMPOS = { projection: { titulo: 1, link: 1, categoria: 1, temCapa: 1, capaUrl: 1, peneira: 1, liberado: 1 } };
  const resumo = lista => { const n = {}; lista.forEach(c => faltas(c).forEach(f => n[f] = (n[f] || 0) + 1)); return Object.entries(n).map(([k, v]) => `${k}: ${v}`).join(', '); };
  // Repetido que o Mestre tirou da vitrine não volta sozinho
  async function barrados() {
    const links = new Set((await cont.find({ 'reservas.0': { $exists: true } }, { projection: { reservas: 1 } }).toArray()).flatMap(c => c.reservas));
    const ids = new Set((await db.collection('saude_log').find({ 'desfazer.tipo': 'repetido' }, { projection: { 'desfazer.ocultos': 1 } }).toArray()).flatMap(x => (x.desfazer.ocultos || []).map(o => o.id)));
    return c => links.has(c.link) || ids.has(String(c._id));
  }
  const mudar = async (lista, set) => { if (lista.length) await cont.updateMany({ _id: { $in: lista.map(c => c._id) } }, { $set: set }); };
  const pendentes = () => cont.find({ status: { $ne: 'Publicado' } }, CAMPOS).toArray();
  let ocupado = false;
  const exclusivo = f => async req => {
    if (ocupado) return { aviso: 'Já estou trabalhando. Espere terminar.' };
    ocupado = true;
    try { return await f(req); } finally { ocupado = false; }
  };
  rota('post', '/api/admin/enviar50', soAdmin, exclusivo(async () => {
    const barrado = await barrados(), todos = (await pendentes()).filter(c => !barrado(c));
    const limpos = todos.filter(c => !faltas(c).length), sujos = todos.filter(c => faltas(c).length), vao = limpos.slice(0, 50);
    await mudar(vao, { status: 'Publicado' });
    await mudar(sujos, { peneira: true });
    return { aviso: `Enviados: ${vao.length}. Completos que faltam enviar: ${limpos.length - vao.length}.${sujos.length ? ` Na peneira: ${sujos.length} (${resumo(sujos)}).` : ''}` };
  }));
  rota('post', '/api/admin/limpar-vitrine', soAdmin, exclusivo(async () => {
    const sujos = (await cont.find({ status: 'Publicado', liberado: { $ne: true } }, CAMPOS).toArray()).filter(c => faltas(c).length);
    await mudar(sujos, { status: 'Aguardando confirmação', peneira: true });
    // o robô 2 tenta de novo nos que ainda não ficaram prontos
    if (sujos.length) await db.collection('saude').deleteMany({ _id: { $in: sujos.map(c => String(c._id)) }, feito: { $ne: true } });
    return { aviso: sujos.length ? `Guardei ${sujos.length} na peneira (${resumo(sujos)}). Nada foi apagado.` : 'A vitrine já está limpa.' };
  }));
  rota('post', '/api/peneira/liberar/:id', soAdmin, async req => {
    if (!ObjectId.isValid(req.params.id)) throw new Error('Card inválido.');
    await cont.updateOne({ _id: new ObjectId(req.params.id) }, { $set: { status: 'Publicado', liberado: true, peneira: false } });
    return { aviso: 'Liberado para a biblioteca.' };
  });
  // Uma só fonte para o admin: os números e os 50 cards saem da mesma consulta
  const inteiros = async filtro => (await cont.find(filtro, { projection: { capaDados: 0, robo: 0 } }).sort({ _id: -1 }).toArray()).map(saida);
  rota('get', '/api/admin/quadro', soAdmin, async req => {
    const barrado = await barrados(), pend = await pendentes();
    await mudar(pend.filter(c => !c.peneira && faltas(c).length), { peneira: true }); // novo sem capa vai direto para a peneira
    const prontos = pend.filter(c => !c.peneira && !faltas(c).length && !barrado(c)).reverse();
    const pag = Math.max(0, Number(req.query.pag) || 0);
    return { prontos: prontos.length, publicado: await cont.countDocuments({ status: 'Publicado' }), itens: await inteiros({ _id: { $in: prontos.slice(pag * 50, pag * 50 + 50).map(c => c._id) } }) };
  });
  rota('get', '/api/admin/publicados', soAdmin, async req => {
    const filtro = { status: 'Publicado' }, q = String(req.query.q || '').slice(0, 80);
    if (q) filtro.titulo = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const itens = await cont.find(filtro, { projection: { capaDados: 0, robo: 0 } }).sort({ _id: -1 }).skip(Math.max(0, Number(req.query.pag) || 0) * 50).limit(50).toArray();
    return { total: await cont.countDocuments(filtro), itens: itens.map(saida) };
  });
  // Quem ficou completo na peneira passa sozinho para a biblioteca
  setInterval(async () => {
    try {
      const barrado = await barrados();
      await mudar((await pendentes()).filter(c => !c.peneira && faltas(c).length), { peneira: true });
      await mudar((await pendentes()).filter(c => c.peneira && !barrado(c) && !faltas(c).length), { status: 'Publicado', peneira: false });
    } catch (e) { console.error('Peneira:', e.message); }
  }, 60000).unref?.();
  rota('get', '/api/peneira', soAdmin, async () => { const l = (await pendentes()).filter(c => c.peneira); return { total: l.length, resumo: resumo(l) }; });
};
