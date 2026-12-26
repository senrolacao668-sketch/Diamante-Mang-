// Saúde instantânea (contagens + 50 por aba) e backup sem capas
const { ObjectId } = require('mongodb');
module.exports = (app, db, { soAdmin, rota }) => {
  const cont = db.collection('conteudos'), fila = db.collection('saude'), log = db.collection('saude_log'), lixo = db.collection('lixeira'), cfg = db.collection('saude_cfg');
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const base = t => { const s = String(t).replace(/^\s*#?\d{1,4}\s*[-–—._)]\s*|^\s*#\d+\s+/, '').replace(/\s*(?:[-–—#]|\bcap\.?|\bv(?:ol)?\.?)?\s*#?\d{1,3}\s*$/i, ''); return s !== t ? norm(s) : ''; };
  const FILTROS = {
    'Peneira': { peneira: true, status: { $ne: 'Publicado' } },
    'Sem capa': { temCapa: { $ne: true }, capaUrl: { $in: [null, ''] } },
    'Sem descrição': { descricao: { $in: [null, ''] } },
    'Sem título ou ano': { $or: [{ ano: { $in: [null, 0, ''] } }, { titulo: { $regex: '^\\s*((epub|pdf|mobi|cbz|ebook|sem titulo|sem título|\\d)[\\s\\d]*)?$', $options: 'i' } }] },
  };
  const daFila = async nome => (await fila.find(nome === 'Link quebrado' ? { link: 'quebrado' } : { tentativas: { $gte: 3 }, feito: { $ne: true } }, { projection: { _id: 1 } }).toArray())
    .filter(x => ObjectId.isValid(x._id)).map(x => new ObjectId(x._id));
  const cartao = async lista => {
    const v = new Map((await fila.find({ _id: { $in: lista.map(c => String(c._id)) } }).toArray()).map(x => [x._id, x]));
    return lista.map(c => { const s = v.get(String(c._id)); return { id: String(c._id), titulo: c.titulo, link: c.link, capa: c.temCapa ? `/api/capa/${c._id}?v=${c.versao}` : c.capaUrl || '',
      info: [c.autor, c.ano, c.categoria, c.status !== 'Publicado' && 'fora da vitrine', s?.duvida, s?.tentativas && `${Math.min(3, s.tentativas)}/3`].filter(Boolean).join(' • ') }; });
  };
  const LEVE = { projection: { titulo: 1, link: 1, autor: 1, ano: 1, categoria: 1, status: 1, temCapa: 1, versao: 1, capaUrl: 1 } };
  const porIds = ids => cont.find({ _id: { $in: ids } }, LEVE).toArray();

  rota('get', '/api/painel', soAdmin, async () => {
    const n = {};
    for (const [nome, f] of Object.entries(FILTROS)) n[nome] = await cont.countDocuments(f);
    for (const nome of ['Para o Mestre olhar', 'Link quebrado']) n[nome] = await cont.countDocuments({ _id: { $in: await daFila(nome) } });
    n.Registro = await log.countDocuments({}); n.Lixeira = await lixo.countDocuments({});
    return { n, feitos: await fila.countDocuments({ feito: true }), jaPassaram: await cont.countDocuments({ peneira: false }) };
  });
  rota('get', '/api/painel/aba', soAdmin, async req => {
    const nome = String(req.query.nome), pag = Math.max(0, Number(req.query.pag) || 0), corta = q => q.slice(pag * 50, pag * 50 + 50);
    if (nome === 'Registro' || nome === 'Lixeira') {
      const col = nome === 'Registro' ? log : lixo;
      const itens = await col.find({}, { projection: { texto: 1, titulo: 1 } }).sort(nome === 'Registro' ? { quando: -1 } : { apagadoEm: -1 }).skip(pag * 50).limit(50).toArray();
      return { total: await col.countDocuments({}), itens: itens.map(x => ({ id: String(x._id), texto: x.texto || x.titulo })) };
    }
    if (nome === 'Possíveis repetidos' || nome === 'Soltos para juntar') {
      const soltos = nome === 'Soltos para juntar', m = new Map(), difer = new Set((await cfg.findOne({ _id: 'diferentes' }))?.lista || []);
      for await (const c of cont.find(soltos ? {} : { status: 'Publicado' }, { projection: { titulo: 1, link: 1, 'capitulos.id': 1 } })) {
        const k = c.capitulos ? '' : soltos ? /\/file\/d\//.test(c.link) && base(c.titulo) : !/^(sem titulo|((epub\d*|pdf|\d+) ?)+)$/.test(norm(c.titulo)) && norm(c.titulo);
        if (k) m.set(k, [...(m.get(k) || []), c._id]);
      }
      const grupos = [...m.values()].filter(g => g.length > 1 && (soltos || !difer.has(g.map(String).sort().join())));
      const itens = []; for (const g of grupos.slice(pag * 10, pag * 10 + 10)) itens.push(await cartao(await porIds(g.slice(0, 100))));
      return { total: grupos.length, porPagina: 10, itens };
    }
    const filtro = FILTROS[nome] || { _id: { $in: await daFila(nome) } };
    const itens = await cont.find(filtro, LEVE).sort({ _id: -1 }).skip(pag * 50).limit(50).toArray();
    return { total: await cont.countDocuments(filtro), itens: await cartao(itens) };
  });

  // Backup: um card por vez, para não encher a memória
  app.get('/api/backup', soAdmin, async (req, res) => {
    res.set({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="diamante-backup-${new Date().toISOString().slice(0, 10)}.json"` });
    try {
      res.write('[');
      let virgula = '';
      for await (const { _id, ...c } of cont.find({}, { projection: { capaDados: 0, textoColado: 0, robo: 0, temCapa: 0, versao: 0 } })) { res.write(virgula + JSON.stringify(c)); virgula = ',\n'; }
      res.end(']');
    } catch (e) { console.error('Backup:', e.message); res.destroy(); } // arquivo cortado não pode parecer completo
  });
  const CAMPOS = ['titulo', 'link', 'descricao', 'categoria', 'autor', 'idioma', 'status', 'capaUrl'];
  rota('post', '/api/backup/importar', soAdmin, async req => {
    const lista = (Array.isArray(req.body?.cards) ? req.body.cards : []).slice(0, 100);
    const tem = new Set((await cont.find({ link: { $in: lista.map(c => String(c?.link)) } }, { projection: { link: 1 } }).toArray()).map(c => c.link));
    let entraram = 0, existiam = 0, erros = 0;
    for (const x of lista) try {
      if (!/^https?:\/\/\S+$/.test(x?.link)) { erros++; continue; }
      if (tem.has(x.link)) { existiam++; continue; }
      const c = {}; for (const k of CAMPOS) c[k] = String(x[k] || '').slice(0, 2000);
      c.ano = Number(x.ano) || null;
      if (Array.isArray(x.capitulos) && x.capitulos.length) c.capitulos = x.capitulos.slice(0, 1000).map(k => ({ id: String(k.id), nome: String(k.nome || '').slice(0, 200) }));
      if (Array.isArray(x.reservas)) c.reservas = x.reservas.slice(0, 2).map(String);
      // o backup não leva a imagem: sem capa, o card espera na peneira
      if (!c.capaUrl) Object.assign(c, { status: 'Aguardando confirmação', peneira: true }); else if (c.status !== 'Publicado') c.status = 'Aguardando confirmação';
      await cont.insertOne(c); tem.add(c.link); entraram++;
    } catch { erros++; }
    return { entraram, existiam, erros };
  });
};
