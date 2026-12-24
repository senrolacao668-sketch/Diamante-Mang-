// Visão dos balões: o servidor chama a Casa; a chave nunca vai ao navegador
module.exports = (app, db, { soLiberado, ehAdmin, alvo }) => {
  const { CASA_URL, CASA_KEY, CASA_MODELO, VISAO_LIBERADA, VISAO_TETO_DIA = 30 } = process.env;
  const base = String(CASA_URL || '').trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  const cache = db.collection('visao'), uso = db.collection('visao_teto'), andando = new Map();
  const pode = req => ehAdmin(req) || VISAO_LIBERADA === 'sim';
  const falha = (status, msg) => Object.assign(new Error(msg), { status });
  app.get('/visao-tela.js', (req, res) => res.sendFile('visao-tela.js', { root: __dirname }));
  app.get('/api/visao', soLiberado, (req, res) => res.json({ pode: pode(req), admin: ehAdmin(req) }));

  // Uma voz fixa por personagem, escolhida pelo nome (igual em toda página e aparelho)
  const M = ['pt-BR-AntonioNeural', 'pt-PT-DuarteNeural', 'en-US-AndrewMultilingualNeural'];
  const F = ['pt-BR-FranciscaNeural', 'pt-PT-RaquelNeural', 'pt-BR-ThalitaMultilingualNeural', 'en-US-AvaMultilingualNeural'];
  const chaveNome = n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const semVoz = b => ['desconhecido', 'narrador', ''].includes(chaveNome(b.quem)) || /som|narra/i.test(b.tipo);
  const comVoz = baloes => baloes.map(b => {
    if (semVoz(b)) return b;
    const lista = b.genero === 'masculina' ? M : b.genero === 'feminina' ? F : [...M, ...F];
    const n = [...chaveNome(b.quem)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    return { ...b, voz: lista[n % lista.length] };
  });
  // Personagens das páginas anteriores já lidas (vem do cache, sem gastar cota)
  async function vistos(arquivo, direcao, pagina) {
    const docs = await cache.find({ arquivo, direcao, v: 2 }).toArray(), nomes = new Map();
    docs.filter(d => d.pagina < pagina).sort((a, b) => a.pagina - b.pagina)
      .forEach(d => d.baloes.filter(b => !semVoz(b)).forEach(b => nomes.has(chaveNome(b.quem)) || nomes.set(chaveNome(b.quem), { quem: b.quem, genero: b.genero })));
    return nomes;
  }

  async function pedir(imagem, direcao, nomes) {
    const ordem = direcao === 'rtl' ? 'mangá: da DIREITA para a ESQUERDA, de cima para baixo' : 'gibi ocidental: da ESQUERDA para a DIREITA, de cima para baixo';
    const pedido = `Leia esta página de quadrinhos. Ordem de leitura: ${ordem}. ` + 'Responda SOMENTE com JSON: {"baloes":[{"quem":"...","genero":"masculina|feminina|neutra","tipo":"fala|narração|pensamento|som","texto":"..."}]}. Em "quem": o nome do personagem só se reconhecer com certeza; sem certeza do nome, uma descrição curta e consistente (ex.: "homem de chapéu"); em caixa de narração, "narrador"; se nem der para saber quem fala, "desconhecido". "genero" é o da voz de quem fala.' + (nomes.size ? ` Personagens já vistos nas páginas anteriores (use exatamente o mesmo nome quando for o mesmo): ${JSON.stringify([...nomes.values()].slice(-40))}.` : '') + ' Copie o texto como está escrito, em português (junte palavras cortadas por hífen). Não invente nada. Se não houver texto, responda {"baloes":[]}.';
    const r = await fetch(base + '/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(90000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CASA_KEY },
      body: JSON.stringify({ model: CASA_MODELO, temperature: 0, messages: [{ role: 'user', content: [{ type: 'text', text: pedido }, { type: 'image_url', image_url: { url: imagem } }] }] }),
    });
    if (!r.ok) {
      console.error('Casa respondeu', r.status);
      throw falha(502, r.status === 429 ? 'A cota da Casa acabou por agora. Tente mais tarde.'
        : [401, 403].includes(r.status) ? 'A Casa recusou a chave do Mangá.' : `A Casa não respondeu (código ${r.status}).`);
    }
    try {
      const t = (await r.json()).choices[0].message.content;
      const lista = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).baloes;
      if (!Array.isArray(lista) || lista.some(b => typeof b?.texto !== 'string')) throw 0;
      return lista.slice(0, 80).map(b => ({ quem: String(b.quem || 'desconhecido').slice(0, 60), genero: ['masculina', 'feminina'].includes(b.genero) ? b.genero : 'neutra', tipo: String(b.tipo || 'fala').slice(0, 20), texto: b.texto.trim().slice(0, 900) })).filter(b => b.texto);
    } catch { throw falha(502, 'A Casa respondeu fora do formato. Toque em tentar de novo.'); }
  }

  app.post('/api/visao/:id', soLiberado, async (req, res) => {
    if (!pode(req)) return res.status(403).json({ erro: 'Narração de balões ainda em teste.' });
    if (!/^https:\/\//.test(base) || !CASA_KEY || !CASA_MODELO) return res.status(503).json({ erro: 'Faltam CASA_URL, CASA_KEY ou CASA_MODELO no Render.' });
    const { pagina, imagem, deNovo } = req.body || {}, direcao = req.body?.direcao === 'rtl' ? 'rtl' : 'ltr';
    const arquivo = await alvo(req);
    if (!arquivo || !Number.isInteger(pagina) || pagina < 1 || !/^data:image\/jpeg;base64,[\w+/=]+$/.test(imagem) || imagem.length > 1900000)
      return res.status(400).json({ erro: 'Página inválida.' });
    const _id = `${arquivo}:${pagina}:${direcao}:v2:${CASA_MODELO}`;
    const salvo = !(deNovo && ehAdmin(req)) && await cache.findOne({ _id });
    if (salvo) return res.json({ baloes: comVoz(salvo.baloes) });
    try {
      let p = andando.get(_id);
      if (!p) {
        if (andando.size >= 2) throw falha(429, 'Já há páginas sendo lidas. Tente em instantes.');
        p = (async () => {
          const dia = new Date(Date.now() - 108e5).toISOString().slice(0, 10); // dia no horário de Brasília
          await uso.updateOne({ _id: dia }, { $inc: { n: 1 } }, { upsert: true });
          if ((await uso.findOne({ _id: dia })).n > Number(VISAO_TETO_DIA)) throw falha(429, 'Teto de páginas de hoje atingido. Volte amanhã.');
          const nomes = await vistos(arquivo, direcao, pagina);
          // o gênero visto primeiro vale, para a voz não trocar
          const baloes = (await pedir(imagem, direcao, nomes)).map(b => ({ ...b, genero: nomes.get(chaveNome(b.quem))?.genero || b.genero }));
          await cache.updateOne({ _id }, { $set: { baloes, arquivo, direcao, pagina, v: 2 } }, { upsert: true });
          return baloes;
        })().finally(() => andando.delete(_id));
        andando.set(_id, p);
      }
      res.json({ baloes: comVoz(await p) });
    } catch (e) { res.status(e.status || 502).json({ erro: e.status ? e.message : 'A Casa demorou ou não respondeu. Tente de novo.' }); }
  });
};
