// Visão dos balões: o servidor chama a Casa; a chave nunca vai ao navegador
module.exports = (app, db, { soLiberado, ehAdmin, alvo }) => {
  const { CASA_URL, CASA_KEY, CASA_MODELO, VISAO_LIBERADA, VISAO_TETO_DIA = 30 } = process.env;
  const base = String(CASA_URL || '').trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  const cache = db.collection('visao'), uso = db.collection('visao_teto'), andando = new Map();
  const pode = req => ehAdmin(req) || VISAO_LIBERADA === 'sim';
  const falha = (status, msg) => Object.assign(new Error(msg), { status });
  app.get('/visao-tela.js', (req, res) => res.sendFile('visao-tela.js', { root: __dirname }));
  app.get('/api/visao', soLiberado, (req, res) => res.json({ pode: pode(req), admin: ehAdmin(req) }));

  const caixaBoa = c => Array.isArray(c) && c.length === 4 && c.every(v => Number.isFinite(v) && v >= 0 && v <= 1000) && c[0] < c[2] && c[1] < c[3];

  async function pedir(imagem, direcao, posicao) {
    const ordem = direcao === 'rtl' ? 'mangá: da DIREITA para a ESQUERDA, de cima para baixo' : 'gibi ocidental: da ESQUERDA para a DIREITA, de cima para baixo';
    const pedido = `Leia esta página de quadrinhos. Ordem de leitura: ${ordem}. Responda SOMENTE com JSON: {"baloes":[{"quem":"nome ou desconhecido","genero":"m|f|?","tipo":"fala|narração|pensamento|som","texto":"..."}]}. Copie o texto como está escrito, em português (junte palavras cortadas por hífen). Não invente nada. Em "genero", diga "m" (homem) ou "f" (mulher) para quem fala, olhando o rabinho do balão e o desenho, mesmo sem saber o nome; use "?" só se não der para ver e na narração e nos sons. Se não houver texto, responda {"baloes":[]}.`
      + (posicao ? ' Em cada item inclua também "caixa": [ymin,xmin,ymax,xmax], o retângulo do balão ou caixa de texto, em números inteiros de 0 a 1000 relativos à altura e à largura da imagem.' : '');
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
      return lista.slice(0, 80).map(b => ({ quem: String(b.quem || 'desconhecido').slice(0, 60), genero: /^[mf]$/.test(b.genero) ? b.genero : '', tipo: String(b.tipo || 'fala').slice(0, 20), texto: b.texto.trim().slice(0, 900), ...(posicao && caixaBoa(b.caixa) ? { caixa: b.caixa.map(Math.round) } : {}) })).filter(b => b.texto);
    } catch { throw falha(502, 'A Casa respondeu fora do formato. Toque em tentar de novo.'); }
  }

  app.post('/api/visao/:id', soLiberado, async (req, res) => {
    if (!pode(req)) return res.status(403).json({ erro: 'Narração de balões ainda em teste.' });
    if (!/^https:\/\//.test(base) || !CASA_KEY || !CASA_MODELO) return res.status(503).json({ erro: 'Faltam CASA_URL, CASA_KEY ou CASA_MODELO no Render.' });
    const { pagina, imagem, deNovo } = req.body || {}, direcao = req.body?.direcao === 'rtl' ? 'rtl' : 'ltr';
    const arquivo = await alvo(req);
    if (!arquivo || !Number.isInteger(pagina) || pagina < 1 || !/^data:image\/jpeg;base64,[\w+/=]+$/.test(imagem) || imagem.length > 1900000)
      return res.status(400).json({ erro: 'Página inválida.' });
    const _id = `${arquivo}:${pagina}:${direcao}:v1:${CASA_MODELO}`;
    const guardado = await cache.findOne({ _id }), refaz = deNovo && ehAdmin(req);
    const temPosicao = !!guardado?.posicao || !!guardado?.baloes?.some(b => b.caixa); // vale também a caixa do lote
    // Posição dos balões: só o administrador pede. Página que já tem posição não perde ao reler.
    const posicao = ehAdmin(req) && (req.body?.posicao === true || temPosicao || (!guardado && req.body?.posicaoSeNova === true));
    if (guardado && !refaz && !(posicao && !temPosicao)) return res.json({ baloes: guardado.baloes });
    try {
      const vaga = _id + (posicao ? ':pos' : '');
      let p = andando.get(vaga);
      if (!p) {
        if (andando.size >= 2) throw falha(429, 'Já há páginas sendo lidas. Tente em instantes.');
        p = (async () => {
          const dia = new Date(Date.now() - 108e5).toISOString().slice(0, 10); // dia no horário de Brasília
          await uso.updateOne({ _id: dia }, { $inc: { n: 1 } }, { upsert: true });
          if ((await uso.findOne({ _id: dia })).n > Number(VISAO_TETO_DIA)) throw falha(429, 'Teto de páginas de hoje atingido. Volte amanhã.');
          const baloes = await pedir(imagem, direcao, posicao);
          // Resposta vazia não apaga uma leitura que já tinha texto
          if (posicao && !baloes.length && guardado?.baloes?.length) throw falha(502, 'A releitura veio vazia. O texto guardado foi mantido.');
          await cache.updateOne({ _id }, { $set: { baloes, v: 2, posicao } }, { upsert: true });
          return baloes;
        })().finally(() => andando.delete(vaga));
        andando.set(vaga, p);
      }
      res.json({ baloes: await p });
    } catch (e) { res.status(e.status || 502).json({ erro: e.status ? e.message : 'A Casa demorou ou não respondeu. Tente de novo.' }); }
  });
};
