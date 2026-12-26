// Lote no servidor: a fila fica no MongoDB e continua com o celular desligado
module.exports = (app, db, { soAdmin, robo, montar }) => {
  const cont = db.collection('conteudos'), fila = db.collection('lote_fila'), cfg = db.collection('lote_cfg');
  const ler = async () => (await cfg.findOne({ _id: 'lote' })) || { estado: 'parado' };
  const gravar = d => cfg.updateOne({ _id: 'lote' }, { $set: d }, { upsert: true });
  const limite = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('demorou demais')), ms).unref?.())]);

  async function iniciar({ link, texto = '', trava = '' }) {
    link = String(link || '').trim();
    if (!/https?:\/\//.test(link)) throw new Error('Cole o link da pasta.');
    if ((await ler()).estado !== 'parado') throw new Error('Já há um lote em andamento. Espere terminar ou cancele.');
    await fila.deleteMany({});
    await gravar({ estado: 'rodando', abrir: true, tentativas: 0, erro: '', link, texto: String(texto).slice(0, 8000), trava, herdada: '' });
    andar();
  }

  async function abrir(l) {
    try {
      const r = await limite(robo.obrasDaPasta(l.link), 600000);
      const obras = r.obras.sort((a, b) => (b.capitulos?.length || 0) - (a.capitulos?.length || 0));
      await fila.deleteMany({});
      if (obras.length) await fila.insertMany(obras.map((o, n) => ({ ordem: n, obra: o, contexto: r.contexto, status: 'fila', tentativas: 0 })));
      await gravar({ abrir: false, erro: obras.length ? '' : 'Não achei conteúdos nesse link.', ...(obras.length ? {} : { estado: 'parado' }) });
    } catch (e) {
      const t = (l.tentativas || 0) + 1;
      await gravar({ tentativas: t, erro: 'Não abri o link: ' + e.message, ...(t >= 3 ? { estado: 'parado' } : {}) });
    }
  }

  // Um item: cria o card, ou completa só o que está vazio
  async function fazer(item, l) {
    const o = item.obra, ja = await cont.findOne({ link: o.link });
    const temNovos = ja && o.capitulos && o.capitulos.length !== ja.capitulos?.length;
    const temCapa = c => c.temCapa || c.capaUrl;
    if (ja && !temNovos && (ja.status === 'Publicado' || (temCapa(ja) && ja.descricao && ja.ano && ja.categoria))) return { status: 'repetido' };
    const link = robo.extrairLinks(o.analisar || o.link)[0] || o.link;
    const r = await limite(robo.analisar({ link, textoColado: '', contexto: item.contexto || '', atual: {},
      limpo: o.capitulos ? { ...o.ia, tituloLimpo: o.ia?.tituloLimpo || o.nome } : o.ia || null }), 240000);
    const p = r.preencher || {}, motivos = [...(r.robo?.motivos || [])];
    const m = item.ordem === 0 ? robo.lerMensagem(l.texto || '') || {} : {};
    let categoria = l.trava || p.categoria || o.ia?.categoriaProvavel || '';
    if (!categoria && l.herdada) { categoria = l.herdada; motivos.push('categoria copiada da coleção: confira'); }
    if (!categoria) motivos.push('escolha a categoria');
    else if (!l.herdada) await gravar({ herdada: categoria });
    const dados = { descricao: m.descricao || p.descricao || '', ano: m.ano || p.ano, autor: m.autor || p.autor || '', categoria };
    const sozinho = (await fila.find({}).toArray()).length === 1;
    const titulo = o.capitulos ? o.ia?.tituloLimpo || o.nome : (sozinho && m.titulo) || p.titulo || o.nome;
    const novo = montar({ ...p, ...dados, titulo, link: o.link, capitulos: o.capitulos, textoColado: item.ordem === 0 ? l.texto : '',
      idioma: p.idioma || 'Português', robo: { ...r.robo, motivos }, status: 'Aguardando confirmação' });
    if (!novo) throw new Error('link inválido');
    const tipos = x => [x.temCapa || x.capaUrl ? 'capa' : '', x.descricao && 'descrição', x.ano && 'ano', x.titulo && 'título', x.autor && 'autor', x.categoria && 'categoria'].filter(Boolean);
    if (!ja) { await cont.insertOne(novo); return { status: 'feito', novo: true, tipos: tipos(novo) }; }
    const set = {};
    for (const k of ['descricao', 'ano', 'autor', 'categoria']) if (!ja[k] && novo[k]) set[k] = novo[k];
    if (!temCapa(ja)) for (const k of ['capaDados', 'temCapa', 'versao', 'capaUrl']) if (novo[k]) set[k] = novo[k];
    if (temNovos) set.capitulos = novo.capitulos;
    if (Object.keys(set).length) await cont.updateOne({ _id: ja._id }, { $set: set });
    return { status: 'feito', novo: false, tipos: tipos(set) };
  }

  let ocupado = false;
  async function andar() {
    if (ocupado) return; ocupado = true;
    try {
      for (;;) {
        const l = await ler();
        if (l.estado !== 'rodando') break;
        if (l.abrir) { await abrir(l); if ((await ler()).abrir) break; continue; }
        const item = (await fila.find({ status: 'fila' }).sort({ tentativas: 1, ordem: 1 }).limit(1).toArray())[0];
        if (!item) { await gravar({ estado: 'parado', fim: Date.now() }); break; }
        await gravar({ atual: item.obra.nome, desde: Date.now() });
        try { await fila.updateOne({ _id: item._id }, { $set: await fazer(item, l) }); }
        catch (e) {
          const t = item.tentativas + 1;
          await fila.updateOne({ _id: item._id }, { $set: { tentativas: t, erro: e.message, status: t >= 3 ? 'erro' : 'fila' } });
        }
      }
    } catch (e) { console.error('Lote:', e.message); }
    finally { ocupado = false; }
  }
  setInterval(andar, 20000).unref?.();

  async function situacao() {
    const l = await ler(), itens = await fila.find({}).toArray(), tipos = {};
    for (const i of itens) for (const t of i.tipos || []) tipos[t] = (tipos[t] || 0) + 1;
    const n = f => itens.filter(f).length;
    let banco = null;
    try { const s = await db.command({ dbStats: 1 }); banco = Math.round(((s.dataSize || 0) + (s.indexSize || 0)) / 1048576); } catch {}
    return { atual: l.estado === 'rodando' ? l.atual || '' : '', minutos: l.desde ? Math.floor((Date.now() - l.desde) / 60000) : 0, estado: l.estado, abrindo: !!l.abrir && l.estado !== 'parado', erro: l.erro || '', total: itens.length,
      entraram: n(i => i.status === 'feito' && i.novo), completados: n(i => i.status === 'feito' && !i.novo), repetidos: n(i => i.status === 'repetido'),
      faltam: n(i => i.status === 'fila'), erros: n(i => i.status === 'erro'),
      porQue: itens.filter(i => i.status === 'erro').slice(0, 10).map(i => `${i.obra.nome}: ${i.erro}`), tipos, bancoMB: banco };
  }
  async function controlar(acao) {
    const l = await ler();
    if (acao === 'pausar' && l.estado === 'rodando') await gravar({ estado: 'pausado' });
    else if (acao === 'continuar' && l.estado === 'pausado') { await gravar({ estado: 'rodando' }); andar(); }
    else if (acao === 'cancelar' && l.estado !== 'parado') { await gravar({ estado: 'parado', abrir: false }); await fila.deleteMany({ status: 'fila' }); }
    else throw new Error(`Não há lote para ${acao}.`);
  }

  // Enviar ou excluir vários de uma vez. ids null = todos os que estão aguardando
  const chaves = async ids => {
    const todos = await cont.find({ status: { $ne: 'Publicado' } }, { projection: { titulo: 1, link: 1, categoria: 1 } }).toArray();
    return ids ? todos.filter(c => ids.includes(String(c._id))) : todos;
  };
  async function enviar(ids) {
    // Repetido que você tirou da vitrine (link guardado como reserva) não volta sozinho
    const reservas = new Set((await cont.find({}, { projection: { reservas: 1 } }).toArray()).flatMap(c => c.reservas || []));
    const ocultos = new Set((await db.collection('saude_log').find({}, { projection: { 'desfazer.tipo': 1, 'desfazer.ocultos': 1 } }).toArray()).filter(x => x.desfazer?.tipo === 'repetido').flatMap(x => (x.desfazer.ocultos || []).map(o => o.id)));
    const lista = await chaves(ids), falhas = [];
    let enviados = 0, semCategoria = 0, repetidos = 0;
    for (const c of lista) {
      if (reservas.has(c.link) || ocultos.has(String(c._id))) repetidos++;
      else if (!c.categoria) semCategoria++;
      else try { await cont.updateOne({ _id: c._id }, { $set: { status: 'Publicado' } }); enviados++; }
      catch (e) { falhas.push(`${c.titulo}: ${e.message}`); }
    }
    return { aviso: `Enviados: ${enviados} de ${lista.length}. Ficaram aguardando: ${semCategoria} sem categoria, ${repetidos} repetidos escondidos, ${falhas.length} com erro.${falhas.length ? ' ' + falhas.slice(0, 3).join(' | ') : ''}` };
  }
  async function excluir(ids) {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Nada selecionado.');
    let n = 0, erros = 0;
    for (const c of await chaves(ids)) try {
      // Vai para a lixeira (3 dias para restaurar), nunca apaga direto
      const lixo = db.collection('lixeira');
      await lixo.deleteOne({ _id: c._id });
      await lixo.insertOne({ _id: c._id, doc: await cont.findOne({ _id: c._id }), titulo: c.titulo, manual: true, apagadoEm: new Date() });
      await cont.deleteOne({ _id: c._id }); n++;
    } catch { erros++; }
    return { aviso: `${n} foram para a lixeira (dá para restaurar por 3 dias). ${erros} com erro.` };
  }

  const rota = (m, url, f) => app[m](url, soAdmin, async (req, res) => {
    try { res.json(await f(req) || { ok: true }); } catch (e) { res.status(400).json({ erro: e.message }); }
  });
  rota('get', '/api/admin/lote', situacao);
  rota('post', '/api/admin/lote/iniciar', req => iniciar(req.body || {}));
  rota('post', '/api/admin/massa/enviar', req => { if (!Array.isArray(req.body?.ids)) throw new Error('Nada selecionado.'); return enviar(req.body.ids); });
  rota('post', '/api/admin/massa/excluir', req => excluir(req.body?.ids));
  rota('post', '/api/admin/lote/:acao', req => controlar(req.params.acao));
  return { situacao, controlar, iniciar, enviar };
};
