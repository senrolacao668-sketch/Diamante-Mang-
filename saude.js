// Robô 2: saúde da biblioteca. Só agrega; nada é apagado sem cópia de 3 dias.
const { ObjectId } = require('mongodb'), zlib = require('zlib'), path = require('path').posix;
module.exports = (app, db, { soAdmin, drive, baixar, robo }) => {
  const cont = db.collection('conteudos'), saude = db.collection('saude'), lixo = db.collection('lixeira'), uso = db.collection('gemini_uso');
  lixo.createIndex({ apagadoEm: 1 }, { expireAfterSeconds: 259200 }).catch(() => {});
  const { GEMINI_MODELO = 'gemini-3.5-flash-lite', GEMINI_TETO_DIA = 450 } = process.env;
  const chaves = () => [process.env.GEMINI_API_KEY_1, process.env.GEMINI_API_KEY_2];
  const idDrive = l => String(l).match(/\/(?:file\/d|folders)\/([\w-]+)/)?.[1];
  const arquivoDe = l => String(l).match(/\/file\/d\/([\w-]+)/)?.[1];
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const tituloRuim = t => !norm(t) || /^(sem titulo|(epub|pdf|mobi|cbz|e|ebook|\d+| )+|epub\d+)$/.test(norm(t));
  const base = t => { const s = String(t).replace(/^\s*#?\d{1,4}\s*[-–—._)]\s*|^\s*#\d+\s+/, '').replace(/\s*(?:[-–—#]|\bv(?:ol)?\.?)?\s*#?\d{1,4}\s*$/i, ''); return s !== t ? norm(s) : ''; };
  const obj = v => ObjectId.isValid(v) ? new ObjectId(v) : null;
  const rota = (metodo, url, fn) => app[metodo](url, soAdmin, async (req, res) => {
    try { res.json(await fn(req) || { ok: true }); } catch (e) { res.status(400).json({ erro: e.message }); }
  });
  const card = async v => { const c = obj(v) && await cont.findOne({ _id: obj(v) }); if (!c) throw new Error('Card não encontrado.'); return c; };
  const guardarCopia = async c => { await lixo.deleteOne({ _id: c._id }); await lixo.insertOne({ _id: c._id, doc: c, titulo: c.titulo, apagadoEm: new Date() }); await cont.deleteOne({ _id: c._id }); await saude.deleteOne({ _id: String(c._id) }); };
  const hoje = () => new Date(Date.now() - 288e5).toISOString().slice(0, 10); // a cota vira à meia-noite do Pacífico

  app.get('/saude', soAdmin, (req, res) => res.sendFile('saude.html', { root: __dirname }));
  rota('get', '/api/saude', async () => {
    const todos = await cont.find({}, { projection: { capaDados: 0, textoColado: 0 } }).toArray();
    const links = new Map((await saude.find({}).toArray()).map(x => [x._id, x.link]));
    const agrupa = (f) => { const m = new Map(); todos.forEach(c => { const k = f(c); if (k) m.set(k, [...(m.get(k) || []), String(c._id)]); }); return [...m].filter(([, v]) => v.length > 1); };
    const soltos = agrupa(c => !c.capitulos && arquivoDe(c.link) && base(c.titulo));
    const repetidos = agrupa(c => norm(c.titulo) && !tituloRuim(c.titulo) && norm(c.titulo));
    const mesmo = agrupa(c => !c.capitulos && idDrive(c.link));
    const gasto = await Promise.all([1, 2].map(async n => chaves()[n - 1] ? (await uso.findOne({ _id: hoje() + ':' + n }))?.n || 0 : null));
    return {
      total: todos.length, varridos: todos.filter(c => links.has(String(c._id))).length, gasto, teto: Number(GEMINI_TETO_DIA),
      cards: todos.map(c => ({ id: String(c._id), titulo: c.titulo, link: c.link, ano: c.ano, categoria: c.categoria, capa: c.temCapa ? `/api/capa/${c._id}?v=${c.versao}` : c.capaUrl || '' })),
      problemas: {
        'Sem capa': todos.filter(c => !c.temCapa && !c.capaUrl).map(c => [String(c._id)]),
        'Sem descrição': todos.filter(c => !c.descricao).map(c => [String(c._id)]),
        'Sem título ou ano': todos.filter(c => tituloRuim(c.titulo) || !c.ano).map(c => [String(c._id)]),
        'Soltos para juntar': soltos.map(x => x[1]),
        'Repetidos': [...repetidos, ...mesmo].map(x => x[1]),
        'Link quebrado': todos.filter(c => links.get(String(c._id)) === 'quebrado').map(c => [String(c._id)]),
      },
      lixeira: (await lixo.find({}, { projection: { titulo: 1 } }).toArray()).map(x => ({ id: String(x._id), titulo: x.titulo })),
    };
  });

  async function testar(c) {
    const alvo = c.capitulos?.[0]?.id || idDrive(c.link);
    let link = 'ignorado';
    if (alvo) {
      const r = await drive('/' + alvo, { fields: 'id,trashed', supportsAllDrives: 'true' });
      if (r.ok) link = (await r.json()).trashed ? 'quebrado' : 'ok';
      else if (r.status === 404) link = 'quebrado';
      else throw new Error(`O Drive pediu pausa (código ${r.status}). Continue mais tarde.`);
    }
    await saude.updateOne({ _id: String(c._id) }, { $set: { link, quando: new Date() } }, { upsert: true });
  }
  rota('post', '/api/saude/varrer', async req => {
    if (req.body?.recomecar) await saude.deleteMany({});
    const feitos = new Set((await saude.find({}).toArray()).map(x => x._id));
    const falta = (await cont.find({}, { projection: { link: 1, capitulos: 1 } }).toArray()).filter(c => !feitos.has(String(c._id)));
    for (const c of falta.slice(0, 8)) await testar(c);
    return { restam: Math.max(0, falta.length - 8) };
  });
  rota('post', '/api/saude/testar/:id', async req => testar(await card(req.params.id)));
  rota('post', '/api/saude/excluir/:id', async req => guardarCopia(await card(req.params.id)));
  rota('post', '/api/saude/restaurar/:id', async req => {
    const x = obj(req.params.id) && await lixo.findOne({ _id: obj(req.params.id) });
    if (!x) throw new Error('A cópia já expirou.');
    await cont.insertOne(x.doc); await lixo.deleteOne({ _id: x._id });
  });

  // Juntar: cria um card com capítulos; os soltos vão para a lixeira (3 dias)
  rota('post', '/api/saude/juntar', async req => {
    const docs = [];
    for (const v of (req.body?.ids || []).slice(0, 500)) docs.push(await card(v));
    if (docs.length < 2 || docs.some(d => d.capitulos || !arquivoDe(d.link))) throw new Error('Só dá para juntar 2 ou mais arquivos soltos.');
    const com = k => docs.find(d => d[k])?.[k], capa = docs.find(d => d.temCapa);
    const titulo = String(req.body.titulo || '').trim().slice(0, 200) || docs[0].titulo;
    const { _id, ...primeiro } = docs[0];
    await cont.insertOne({ ...primeiro, titulo, link: docs[0].link.split('#')[0] + '#serie=' + encodeURIComponent(norm(titulo)),
      descricao: com('descricao') || '', ano: com('ano') || null, categoria: com('categoria') || '',
      ...(capa && { temCapa: true, capaDados: capa.capaDados, versao: capa.versao }),
      status: docs.some(d => d.status === 'Publicado') ? 'Publicado' : docs[0].status,
      capitulos: docs.map(d => ({ id: arquivoDe(d.link), nome: d.titulo })) });
    for (const d of docs) await guardarCopia(d);
  });
  async function listar(pasta) {
    const r = await drive('', { q: `'${pasta}' in parents and trashed=false`, orderBy: 'folder,name_natural', pageSize: 1000, fields: 'files(id,name,mimeType)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (!r.ok) throw new Error(`O Drive não listou a pasta (código ${r.status}).`);
    return (await r.json()).files;
  }
  // Pasta com números na frente e títulos variados: acha os cards daquela pasta, na ordem
  rota('post', '/api/saude/pasta', async req => {
    const pasta = idDrive(req.body?.link); if (!pasta) throw new Error('Cole o link de uma pasta do Drive.');
    const arquivos = await listar(pasta), cards = await cont.find({}, { projection: { link: 1, capitulos: 1 } }).toArray(), ids = [];
    for (const f of arquivos) { const c = cards.find(x => !x.capitulos && arquivoDe(x.link) === f.id); if (c) ids.push(String(c._id)); }
    return { ids };
  });

  // Duas chaves em rodízio, com teto diário e pausa entre pedidos
  let vez = 0; const ultima = [0, 0];
  async function gemini(pedido) {
    for (let t = 0; t < 2; t++) {
      const n = (vez++) % 2, chave = chaves()[n], _id = hoje() + ':' + (n + 1);
      if (!chave || ((await uso.findOne({ _id }))?.n || 0) >= Number(GEMINI_TETO_DIA)) continue;
      await new Promise(ok => setTimeout(ok, Math.max(0, ultima[n] + 7000 - Date.now()))); ultima[n] = Date.now();
      await uso.updateOne({ _id }, { $inc: { n: 1 } }, { upsert: true });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODELO}:generateContent`, { method: 'POST', signal: AbortSignal.timeout(40000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
        body: JSON.stringify({ contents: [{ parts: [{ text: pedido }] }], generationConfig: { responseMimeType: 'application/json' } }) });
      if (!r.ok) { console.error('Gemini', n + 1, r.status); continue; }
      return JSON.parse((await r.json()).candidates[0].content.parts[0].text);
    }
    throw new Error('As duas Gemini estão sem cota, sem chave ou não responderam.');
  }
  rota('post', '/api/saude/completar/:id', async req => {
    const c = await card(req.params.id);
    if (tituloRuim(c.titulo)) throw new Error('Título ruim: use "Ler EPUB" ou edite o nome.');
    if (c.descricao && c.ano) return { aviso: 'Já tem descrição e ano.' };
    const d = await gemini(`Obra: ${JSON.stringify({ titulo: c.titulo, autor: c.autor, categoria: c.categoria })}. Responda JSON {"certeza":"alta|baixa","ano":number|null,"descricao":"sinopse em português, até 3 frases"}. Só use "alta" se tiver certeza de qual obra é; não invente.`);
    const set = {};
    if (d.certeza === 'alta') {
      if (!c.descricao && d.descricao) set.descricao = String(d.descricao).slice(0, 2000);
      if (!c.ano && Number.isInteger(d.ano)) set.ano = d.ano;
    }
    if (!Object.keys(set).length) return { aviso: 'A Gemini não teve certeza; nada mudou.' };
    set.robo = { ...c.robo, motivos: [...(c.robo?.motivos || []), 'completado pela Gemini: confira'] };
    await cont.updateOne({ _id: c._id }, { $set: set });
    return { aviso: 'Completado.' };
  });
  rota('post', '/api/saude/capa/:id', async req => {
    const c = await card(req.params.id);
    if (c.temCapa || c.capaUrl) return { aviso: 'Este card já tem capa.' };
    const link = c.capitulos ? `https://drive.google.com/file/d/${c.capitulos[0].id}/view` : c.link;
    const p = (await robo.analisar({ link, atual: { titulo: tituloRuim(c.titulo) ? '' : c.titulo, descricao: c.descricao, categoria: c.categoria } })).preencher;
    const set = p.capa ? { capaDados: p.capa.split(',')[1], temCapa: true, versao: Date.now() } : p.capaUrl ? { capaUrl: p.capaUrl } : null;
    if (!set) return { aviso: 'Nenhuma fonte achou capa.' };
    await cont.updateOne({ _id: c._id }, { $set: set });
    return { aviso: 'Capa colocada: confira.' };
  });

  // EPUB: tira título, autor, sinopse e capa de dentro do arquivo
  function abrirZip(b) {
    const fim = b.lastIndexOf(Buffer.from([80, 75, 5, 6])); if (fim < 0) throw new Error('EPUB inválido.');
    const m = new Map(); let p = b.readUInt32LE(fim + 16);
    for (let i = 0; i < b.readUInt16LE(fim + 10); i++) {
      const tam = b.readUInt16LE(p + 28);
      m.set(b.toString('utf8', p + 46, p + 46 + tam), { metodo: b.readUInt16LE(p + 10), n: b.readUInt32LE(p + 20), o: b.readUInt32LE(p + 42) });
      p += 46 + tam + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    }
    return nome => { const e = m.get(nome); if (!e) return null; const i = e.o + 30 + b.readUInt16LE(e.o + 26) + b.readUInt16LE(e.o + 28), d = b.subarray(i, i + e.n); return e.metodo ? zlib.inflateRawSync(d, { maxOutputLength: 5e6 }) : d; };
  }
  const limpo = t => String(t || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  let lendo = false;
  rota('post', '/api/saude/epub/:id', async req => {
    const c = await card(req.params.id);
    let arquivo = c.capitulos?.[0]?.id || arquivoDe(c.link);
    if (!arquivo) arquivo = (await listar(idDrive(c.link))).find(f => /\.epub$/i.test(f.name))?.id;
    if (!arquivo) throw new Error('Não achei EPUB neste card.');
    const meta = await (await drive('/' + arquivo, { fields: 'name,size' })).json();
    if (!/\.epub$/i.test(meta.name) || !(Number(meta.size) <= 3e7)) throw new Error('Não é EPUB ou passa de 30 MB.');
    if (lendo) throw new Error('Já estou lendo um EPUB.');
    lendo = true;
    try {
      const { r, erro } = await baixar(arquivo, null, AbortSignal.timeout(90000)); if (erro) throw new Error(erro);
      const zip = abrirZip(Buffer.from(await r.arrayBuffer()));
      const opf = String(zip('META-INF/container.xml')).match(/full-path="([^"]+)"/)[1], x = String(zip(opf));
      const tag = n => limpo(x.match(new RegExp(`<dc:${n}[^>]*>([\\s\\S]*?)</dc:${n}>`, 'i'))?.[1]);
      const set = {};
      if (tituloRuim(c.titulo) && tag('title')) set.titulo = tag('title').slice(0, 200);
      if (!c.autor && tag('creator')) set.autor = tag('creator').slice(0, 200);
      if (!c.descricao && tag('description')) set.descricao = tag('description').slice(0, 2000);
      if (!c.temCapa && !c.capaUrl) {
        const itens = [...x.matchAll(/<item\b[^>]*>/g)].map(m => Object.fromEntries([...m[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]])));
        const idCapa = x.match(/<meta[^>]*name="cover"[^>]*content="([^"]+)"/)?.[1] || x.match(/<meta[^>]*content="([^"]+)"[^>]*name="cover"/)?.[1];
        const it = itens.find(i => i.properties?.includes('cover-image')) || itens.find(i => i.id === idCapa) || itens.find(i => /^image/.test(i['media-type']) && /cover|capa/i.test(i.href));
        const img = it && zip(path.join(path.dirname(opf), decodeURIComponent(it.href)));
        if (img && img.length < 14e5 && (img[0] === 0xff || img[0] === 0x89)) Object.assign(set, { capaDados: img.toString('base64'), temCapa: true, versao: Date.now() });
      }
      if (!Object.keys(set).length) return { aviso: 'O EPUB não trouxe nada novo.' };
      await cont.updateOne({ _id: c._id }, { $set: set });
      return { aviso: 'Lido do EPUB: ' + Object.keys(set).filter(k => !['capaDados', 'versao'].includes(k)).join(', ') };
    } finally { lendo = false; }
  });
};
