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
  let enviando = false;
  rota('post', '/api/admin/enviar50', soAdmin, async () => {
    if (enviando) return { aviso: 'Já estou enviando. Espere terminar.' };
    enviando = true;
    try {
      // Repetido que o Mestre tirou da vitrine não volta sozinho
      const reservas = (await cont.find({ 'reservas.0': { $exists: true } }, { projection: { reservas: 1 } }).toArray()).flatMap(c => c.reservas);
      const ocultos = (await db.collection('saude_log').find({ 'desfazer.tipo': 'repetido' }, { projection: { 'desfazer.ocultos': 1 } }).toArray())
        .flatMap(x => (x.desfazer.ocultos || []).map(o => o.id)).filter(x => ObjectId.isValid(x)).map(x => new ObjectId(x));
      const pendente = { status: { $ne: 'Publicado' }, categoria: { $nin: ['', null] }, link: { $nin: reservas }, _id: { $nin: ocultos } };
      const ids = (await cont.find(pendente, { projection: { _id: 1 } }).limit(50).toArray()).map(c => c._id);
      if (ids.length) await cont.updateMany({ _id: { $in: ids } }, { $set: { status: 'Publicado' } });
      const faltam = await cont.countDocuments(pendente), presos = await cont.countDocuments({ status: { $ne: 'Publicado' } }) - faltam;
      return { aviso: `Enviados agora: ${ids.length}. Faltam: ${faltam}.${presos ? ` Ficam aguardando (sem categoria ou repetidos): ${presos}.` : ''}` };
    } finally { enviando = false; }
  });
};
