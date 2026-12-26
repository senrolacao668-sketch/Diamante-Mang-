'use strict';
const ia = require('./robo-ia');
// Robô automático do Diamante Mangá — regra do Acervo adaptada.
// Só preenche campo vazio, só com certeza alta, nunca trava a colagem.

const CATEGORIAS = ['Mangá Anime', 'Filmes', 'Séries', 'Livros', 'HQs', 'Animes'];
const UA = { 'User-Agent': 'DiamanteManga/1.0 (robo de catalogo)' };

const semAcento = s => String(s || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase();
const norm = s => semAcento(s).replace(/[^a-z0-9]+/g, ' ').trim();

// --- Passo A: entender o que foi colado ---------------------------------
function extrairLinks(texto) {
  return [...new Set(String(texto || '')
    .match(/https?:\/\/[^\s<>"']+/gi) || [])]
    .map(u => u.replace(/[),.;]+$/, ''));
}

function driveDoLink(link) {
  const arq = String(link).match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (arq) return { driveId: arq[1], driveTipo: 'arquivo' };
  const pasta = String(link).match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?(?:mobile\/)?folders\/([\w-]+)/);
  if (pasta) return { driveId: pasta[1], driveTipo: 'pasta' };
  const q = String(link).match(/[?&]id=([\w-]+)/);
  if (/drive\.google\.com/.test(link) && q) return { driveId: q[1], driveTipo: 'arquivo' };
  return { driveId: '', driveTipo: '' };
}

// Limpa nome de arquivo/pasta sem estragar nome que já está limpo.
function limparTitulo(nome) {
  let t = String(nome || '')
    .replace(/\.(pdf|epub|cbz|cbr|txt|mp4|mkv|avi|zip|rar)$/i, '')
    .replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(z-?library|1080p|720p|480p|web-?dl|bluray|x264|x265|aac)\b/gi, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ').replace(/(\bpor\s+)?@\S+/gi, ' ')
    .replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(hqs?|mang[aá]s?|livros?)\s*[-–:]\s*/i, '').replace(/^\d{1,3}\s*[-.)]\s+/, '')
    .replace(/\bcomics\s+by\b.*$/i, '').replace(/^[\s\-–—_.:|]+|[\s\-–—_:|]+$/g, '').trim();
  return t;
}

function anoDaPista(texto) {
  const m = String(texto || '').match(/\b(1[0-9]\d{2}|20[0-4]\d)\b/);
  return m ? Number(m[1]) : null;
}

// Lê nome/tipo/miniatura no Drive. Sem chave ou sem permissão: devolve
// null e o robô segue com as outras pistas (nunca trava).
async function lerDrive(driveId) {
  const chave = process.env.DRIVE_API_KEY;
  if (!driveId || !chave) return null;
  const campos = 'name,mimeType,size,thumbnailLink';
  const url = 'https://www.googleapis.com/drive/v3/files/' +
    encodeURIComponent(driveId) + '?fields=' + campos +
    '&key=' + encodeURIComponent(chave);
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { erro: 'Drive respondeu ' + r.status };
    return await r.json();
  } catch { return { erro: 'Drive não respondeu' }; }
}

// --- Passo B: categoria por pontos ---------------------------------------
function pontuarCategoria(pista) {
  const t = ' ' + norm(pista) + ' ';
  const p = Object.fromEntries(CATEGORIAS.map(c => [c, 0]));
  const soma = (cat, palavras, peso) => {
    for (const w of palavras) if (t.includes(' ' + w.trim() + ' ')) p[cat] += peso;
  };
  soma('Mangá Anime', ['manga', 'capitulo', 'cap ', 'scan'], 3);
  soma('Livros', ['livro', 'romance', 'apostila', 'ebook', 'autor'], 3);
  soma('HQs', ['hq', 'hqs', 'marvel', 'dc comics', 'vingadores', 'x men', 'quadrinhos', 'gibi', 'comic'], 3);
  soma('Animes', ['anime', 'episodio', 'ep '], 3);
  soma('Filmes', ['filme'], 1);
  soma('Séries', ['serie', 'temporada', 't01e', 's01e'], 3);
  if (/\bepub\b/.test(t)) p['Livros'] += 4;
  if (/\.(cbz|cbr)\b/.test(t)) { p['HQs'] += 2; p['Mangá Anime'] += 1; }
  if (/\.(mp4|mkv|avi)\b/.test(t)) { p['Filmes'] += 2; p['Animes'] += 1; }
  const ordenado = Object.entries(p).sort((a, b) => b[1] - a[1]);
  const [cat, pontos] = ordenado[0];
  const segundo = ordenado[1][1];
  // Certeza só se pontuou e abriu distância do segundo.
  return { categoria: pontos > 0 ? cat : '', certeza: pontos >= 3 && pontos > segundo, pontos };
}

// --- Passo D: idioma só com pista ----------------------------------------
function idiomaDaPista(pista) {
  const t = norm(pista);
  if (/\b(pt br|portugues|dublado|legendado)\b/.test(t)) return { idioma: 'Português', prova: 'pista no texto/nome' };
  if (/\b(ingles|english|eng)\b/.test(t)) return { idioma: 'Inglês', prova: 'pista no texto/nome' };
  if (/\b(espanhol|espanol|esp)\b/.test(t)) return { idioma: 'Espanhol', prova: 'pista no texto/nome' };
  if (/\b(japones|japanese|raw)\b/.test(t)) return { idioma: 'Japonês', prova: 'pista no texto/nome' };
  const pt = (t.match(/\b(de|que|para|com|uma|nao|por)\b/g) || []).length;
  const en = (t.match(/\b(the|and|of|to|with|for)\b/g) || []).length;
  if (pt >= 4 && pt > en * 2) return { idioma: 'Português', prova: 'idioma do texto colado' };
  if (en >= 4 && en > pt * 2) return { idioma: 'Inglês', prova: 'idioma do texto colado' };
  return { idioma: '', prova: '' }; // sem pista: não carimba no escuro
}

// --- Casamento de nome: primeiro resultado NÃO é prova -------------------
function parecido(a, b) {
  const A = new Set(norm(a).split(' ').filter(Boolean));
  const B = new Set(norm(b).split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let iguais = 0; for (const w of A) if (B.has(w)) iguais++;
  return iguais / Math.max(A.size, B.size);
}
// 1 = igual; >= 0.8 com ano batendo = certeza alta; resto = dúvida.

// --- Passo C: fontes ------------------------------------------------------
async function buscarMangaDex(titulo) {
  const url = 'https://api.mangadex.org/manga?limit=5&includes[]=cover_art' +
    '&includes[]=author&title=' + encodeURIComponent(titulo);
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.data || []).map(m => {
    const capa = (m.relationships || []).find(x => x.type === 'cover_art');
    const autor = (m.relationships || []).find(x => x.type === 'author');
    const titulos = [m.attributes.title?.en, m.attributes.title?.['pt-br'],
      ...(m.attributes.altTitles || []).flatMap(o => Object.values(o))].filter(Boolean);
    return {
      fonte: 'MangaDex', titulos, titulo: titulos[0] || '',
      descricao: m.attributes.description?.['pt-br'] || m.attributes.description?.en || '',
      ano: m.attributes.year || null,
      autor: autor?.attributes?.name || '',
      capaUrl: capa ? 'https://uploads.mangadex.org/covers/' + m.id + '/' +
        capa.attributes.fileName + '.512.jpg' : ''
    };
  });
}

async function buscarAniList(titulo, tipo) { // tipo: 'MANGA' | 'ANIME'
  const query = `query ($s: String, $t: MediaType) {
    Page(perPage: 5) { media(search: $s, type: $t) {
      title { romaji english } description(asHtml: false)
      startDate { year } coverImage { large } format } } }`;
  const r = await fetch('https://graphql.anilist.co', {
    method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { s: titulo, t: tipo } }),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.data?.Page?.media || []).map(m => ({
    fonte: 'AniList',
    titulos: [m.title?.english, m.title?.romaji].filter(Boolean),
    titulo: m.title?.english || m.title?.romaji || '',
    descricao: String(m.description || '').replace(/<[^>]+>/g, ''),
    ano: m.startDate?.year || null, autor: '',
    capaUrl: m.coverImage?.large || ''
  }));
}


async function buscarKitsu(titulo, tipo) { // tipo: 'manga' | 'anime' — substituta da AniList bloqueada
  const url = 'https://kitsu.io/api/edge/' + tipo + '?page[limit]=5&filter[text]=' + encodeURIComponent(titulo);
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.data || []).map(m => {
    const a = m.attributes || {};
    const titulos = [a.canonicalTitle, a.titles?.en, a.titles?.en_jp].filter(Boolean);
    return {
      fonte: 'Kitsu', titulos, titulo: titulos[0] || '',
      descricao: a.synopsis || '',
      ano: a.startDate ? Number(a.startDate.slice(0, 4)) : null,
      autor: '', capaUrl: a.posterImage?.large || a.posterImage?.medium || ''
    };
  });
}


async function buscarShikimori(titulo, tipo) { // tipo: 'mangas' | 'animes' — terceira fonte, sem chave
  const url = 'https://shikimori.one/api/' + tipo + '?limit=5&search=' + encodeURIComponent(titulo);
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  return (Array.isArray(j) ? j : []).map(m => ({
    fonte: 'Shikimori', titulos: [m.name].filter(Boolean), titulo: m.name || '',
    descricao: '', ano: m.aired_on ? Number(m.aired_on.slice(0, 4)) : null,
    autor: '', capaUrl: m.image?.original ? 'https://shikimori.one' + m.image.original : ''
  }));
}


async function buscarTVMaze(titulo) { // séries, grátis e sem chave
  const url = 'https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(titulo);
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  return (Array.isArray(j) ? j : []).slice(0, 5).map(x => {
    const s = x.show || {};
    return {
      fonte: 'TVMaze', titulos: [s.name].filter(Boolean), titulo: s.name || '',
      descricao: String(s.summary || '').replace(/<[^>]+>/g, ''),
      ano: s.premiered ? Number(s.premiered.slice(0, 4)) : null,
      autor: '', capaUrl: s.image?.original || s.image?.medium || ''
    };
  });
}

async function buscarOpenLibrary(titulo, autor) {
  const q = encodeURIComponent(titulo + (autor ? ' ' + autor : ''));
  const url = 'https://openlibrary.org/search.json?limit=5' +
    '&fields=key,title,author_name,first_publish_year,cover_i,language' +
    '&q=' + q;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.docs || []).map(d => ({
    fonte: 'Open Library', chave: d.key, titulos: [d.title].filter(Boolean),
    titulo: d.title || '', descricao: '',
    ano: d.first_publish_year || null,
    autor: (d.author_name || [])[0] || '',
    capaUrl: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg' : ''
  }));
}
// Descrição de livro: se precisar, buscar a obra depois do casamento:
// GET https://openlibrary.org + doc.key + '.json -> description
// (string ou {value}). Só pro vencedor, nunca pra lista inteira.

// Escolhe o vencedor só com casamento forte; senão devolve null (dúvida).
function escolher(candidatos, tituloPista, anoPista) {
  let melhor = null;
  for (const c of candidatos) {
    const nota = Math.max(...c.titulos.map(t => parecido(t, tituloPista)), 0);
    const anoOk = !anoPista || !c.ano || Math.abs(c.ano - anoPista) <= 1;
    if (nota >= 0.8 && anoOk && (!melhor || nota + (c.capaUrl ? 0.05 : 0) > melhor.nota + (melhor.capaUrl ? 0.05 : 0)))
      melhor = { ...c, nota };
  }
  return melhor;
}

module.exports = { CATEGORIAS, extrairLinks, driveDoLink, limparTitulo,
  anoDaPista, lerDrive, pontuarCategoria, idiomaDaPista, parecido,
  buscarMangaDex, buscarAniList, buscarOpenLibrary, escolher };

// Lê a mensagem do amigo (WhatsApp): com rótulos ou só solta.
const ROTULO = /^(t[ií]tulo|nome|livro|obra|autora?|ano|lan[cç]amento|publica[cç][aã]o|descri[cç][aã]o|sinopse|resumo|sobre[^:]{0,20}|idioma|categoria|g[eê]nero|link)\s*(?::|-\s|$)\s*(.*)$/i;
function lerMensagem(texto) {
  const r = { titulo: '', autor: '', ano: null, descricao: '' };
  const solto = [], desc = [];
  let naDescricao = false, negrito = '';
  for (const bruta of String(texto).split('\n')) {
    const marcada = bruta.trim();
    const linha = marcada.replace(/https?:\/\/\S+/g, '').replace(/[*_~`]/g, '')
      .replace(/^[^\p{L}\p{N}"“(]+/u, '').trim();
    if (!linha) continue;
    const m = linha.match(ROTULO);
    if (m) {
      const k = semAcento(m[1]), v = m[2].trim();
      naDescricao = /^(desc|sinopse|resumo|sobre)/.test(k);
      if (naDescricao) { if (v) desc.push(v); }
      else if (/^(titulo|nome|livro|obra)/.test(k)) r.titulo = v;
      else if (k.startsWith('autor')) r.autor = v;
      else if (/^(ano|lanc|publi)/.test(k)) r.ano = Number(v.match(/\b(1\d{3}|20\d{2})\b/)?.[1]) || null;
      continue;
    }
    if (naDescricao) { desc.push(linha); continue; }
    if (!negrito && /^\W*\*[^*]+\*\W*$/.test(marcada)) negrito = linha;
    if (/^_[^_]+_$/.test(marcada) && !r.autor) { r.autor = linha; continue; }
    const soAno = linha.match(/^\(?((?:1[5-9]|20)\d{2})\)?$/);
    if (soAno) { r.ano ||= Number(soAno[1]); continue; }
    solto.push(linha);
  }
  if (!r.titulo) r.titulo = negrito || (solto[0]?.length <= 100 ? solto[0] : '');
  const noTitulo = r.titulo.match(/\s*\(((?:1[0-9]|20)\d{2})\)/);
  if (noTitulo) { r.ano ||= Number(noTitulo[1]); r.titulo = r.titulo.replace(noTitulo[0], '').trim(); }
  r.descricao = (desc.length ? desc : solto.filter(x => x.length > 80 && x !== r.titulo)).join(' ').slice(0, 2000);
  return r;
}
async function descricaoDoLivro(chave) {
  try {
    const r = await fetch('https://openlibrary.org' + chave + '.json', { headers: UA, signal: AbortSignal.timeout(8000) });
    const d = (await r.json()).description;
    return String(d?.value || d || '').slice(0, 2000);
  } catch { return ''; }
}

// Analisa UM link + texto colado e devolve o que preencher.
// Nunca lança erro pra fora: problema vira motivo no relatório.
// --- Olhar dentro da pasta ---------------------------------------------------
const PASTA = 'application/vnd.google-apps.folder';
async function listarPasta(id) {
  const chave = process.env.DRIVE_API_KEY;
  if (!chave) throw new Error('Falta a DRIVE_API_KEY no Render.');
  const itens = []; let pageToken = '';
  do {
    const q = new URLSearchParams({ q: `'${id}' in parents and trashed=false`, orderBy: 'folder,name_natural', pageSize: 200,
      fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink)', supportsAllDrives: true, includeItemsFromAllDrives: true, pageToken, key: chave });
    const r = await fetch('https://www.googleapis.com/drive/v3/files?' + q, { headers: UA, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('O Drive não listou a pasta (código ' + r.status + ').');
    const d = await r.json();
    itens.push(...d.files); pageToken = d.nextPageToken || '';
  } while (pageToken && itens.length < 1000);
  return itens;
}
// Junta edições numeradas do mesmo nome e divide pastas (também pasta dentro de pasta)
const EH_LIVRO = f => f.mimeType === 'application/pdf' || /\.(pdf|epub|cbz|cbr)$/i.test(f.name);
const linkPasta = id => 'https://drive.google.com/drive/folders/' + id;
const linkArquivo = id => 'https://drive.google.com/file/d/' + id + '/view';
const semExt = n => n.replace(/\.(pdf|epub|cbz|cbr)$/i, '').trim();
function numeracao(nome) {
  const m = semExt(nome).match(/^(.*?)(?:\s*[-–—_]\s*|\s*#\s*|\s+(?=\d{1,3}(?:\s*\([^)]*\))?$)|^)(\d{1,4})(?:\s*\([^)]*\))?$/);
  return m && { base: m[1].replace(/[\s\-–—_#.]+$/, '').trim(), n: Number(m[2]) };
}
function agrupar(arquivos, nomePasta) {
  const series = new Map(), soltos = [];
  for (const f of arquivos) {
    const x = numeracao(f.name);
    if (!x) { soltos.push(f); continue; }
    const nome = /^(cap([ií]tulo)?\.?|vol(ume)?\.?|edi[çc][ãa]o|parte|n[úu]mero)?$/i.test(x.base) ? nomePasta : x.base;
    const k = nome.toLowerCase();
    if (!series.has(k)) series.set(k, { nome, itens: [] });
    series.get(k).itens.push({ f, n: x.n });
  }
  for (const [k, g] of series) if (g.itens.length < 2) { soltos.push(g.itens[0].f); series.delete(k); }
  return { series: [...series.values()], soltos };
}
async function varrer(id, nomePasta, raiz, saida, nivel) {
  const itens = await listarPasta(id);
  const pastas = itens.filter(f => f.mimeType === PASTA), { series, soltos } = agrupar(itens.filter(EH_LIVRO), nomePasta);
  // Pasta simples (um só título dentro) continua sendo um card só
  if (!raiz && !pastas.length && series.length <= 1) {
    if (series.length || soltos.length) saida.push({ nome: nomePasta, link: linkPasta(id) });
    return;
  }
  for (const g of series) {
    const caps = g.itens.sort((a, b) => a.n - b.n).map(({ f }) => ({ id: f.id, nome: f.name }));
    saida.push({ nome: g.nome, link: linkPasta(id) + '#serie=' + encodeURIComponent(g.nome.toLowerCase()), analisar: linkArquivo(caps[0].id), capitulos: caps });
  }
  soltos.forEach(f => saida.push({ nome: semExt(f.name), link: linkArquivo(f.id) }));
  for (const p of pastas) {
    if (nivel >= 4 || saida.length >= 500) saida.push({ nome: p.name, link: linkPasta(p.id) });
    else await varrer(p.id, p.name, false, saida, nivel + 1);
  }
}
async function obrasDaPasta(link) {
  const { driveId, driveTipo } = driveDoLink(String(link).replace(/\/u\/\d+\//, '/'));
  if (!driveId) throw new Error('Cole um link de pasta ou arquivo do Drive.');
  const pai = await lerDrive(driveId);
  const obras = [];
  if (driveTipo === 'pasta') await varrer(driveId, pai?.name || 'Coleção', true, obras, 0);
  else obras.push({ nome: semExt(pai?.name || 'Sem título'), link: linkArquivo(driveId) });
  const grupos = [];
  for (let i = 0; i < obras.length; i += 20) grupos.push(obras.slice(i, i + 20).map((o, n) => ({ id: i + n + 1, nome: o.nome })));
  const limpos = await Promise.all(grupos.map(g => ia.limparTitulosIA(g)));
  limpos.forEach(m => m?.forEach((v, id) => { if (obras[id - 1]) obras[id - 1].ia = v; }));
  return { contexto: driveTipo === 'pasta' ? pai?.name || '' : '', obras };
}
// A primeira página do primeiro volume é a capa. Guardada como imagem: o link do Drive vence
async function capaDoDrive(arq, motivos) {
  const fontes = [arq.thumbnailLink?.replace(/=s\d+$/, '=s500'), arq.id && 'https://drive.google.com/thumbnail?id=' + arq.id + '&sz=w500'].filter(Boolean);
  let porque = 'sem miniatura';
  for (const url of [...fontes, ...fontes]) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
      const b = Buffer.from(await r.arrayBuffer());
      const tipo = b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : '';
      if (r.ok && tipo && b.length > 3000 && b.length < 1400000) return 'data:image/' + tipo + ';base64,' + b.toString('base64');
      porque = 'código ' + r.status;
      if (r.status === 429) await new Promise(ok => setTimeout(ok, 2000));
    } catch { porque = 'demorou demais'; }
  }
  motivos.push('a capa do Drive não veio (' + porque + ')');
  return '';
}
// Nomes para procurar: sem ano, sem "v5", sem crédito, e o subtítulo sozinho
function variantes(t) {
  const base = t.replace(/\b(19|20)\d{2}\b|\bv\d+\b/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s:–-]+|[\s:–-]+$/g, '');
  const partes = base.split(/\s*:\s*|\s+[-–]\s+/);
  return [...new Set([base, partes.length > 1 ? partes.at(-1) : '', partes[0]])].filter(x => x.length > 3).slice(0, 3);
}

// Wikipédia em português: sinopse, capa e que tipo de obra é
async function buscarWiki(titulo, dica) {
  const q = new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: titulo + ' ' + dica, gsrlimit: 5,
    prop: 'extracts|pageimages', exintro: 1, explaintext: 1, exlimit: 5, piprop: 'thumbnail|name', pithumbsize: 500, pilicense: 'any' });
  const j = await pegar('https://pt.wikipedia.org/w/api.php?' + q);
  const lista = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index).map(p => {
    const inicio = semAcento(p.extract).slice(0, 400);
    const categoria = /\bmanga\b/.test(inicio) ? 'Mangá Anime' : /quadrinhos|comic|marvel|dc comics/.test(inicio) ? 'HQs'
      : /\b(romance|livro)\b/.test(inicio) ? 'Livros' : '';
    return { titulo: p.title, descricao: p.extract || '', capaUrl: /\.jpe?g$/i.test(p.pageimage || '') && !/sem.?imagem|no.?image/i.test(p.pageimage) ? p.thumbnail?.source || '' : '', categoria, nota: parecido(p.title.replace(/\([^)]*\)/g, ''), titulo) };
  });
  return lista.filter(x => x.categoria && x.nota >= 0.6).sort((a, b) => b.nota - a.nota)[0] || null;
}

// --- Fontes com chave (ficam no Render) e BrasilAPI ---------------------------
const semHtml = t => String(t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
async function pegar(url) {
  let r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (r.status === 429) { await new Promise(ok => setTimeout(ok, 2500)); r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) }); }
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const melhor = (lista, titulo) => lista.map(x => ({ ...x, nota: parecido(x.titulo, titulo) }))
  .filter(x => x.nota >= 0.8 && (x.descricao || x.capaUrl)).sort((a, b) => b.nota - a.nota || !!b.descricao - !!a.descricao)[0] || null;
async function buscarGoogle(titulo) {
  const chave = process.env.GOOGLE_BOOKS_KEY || process.env.GOOGLE_BOOKS_API_KEY;
  const daCasa = async () => melhor((await ia.buscarGoogleBooksCasa(titulo)) || [], titulo);
  if (!chave) return daCasa();
  let j;
  try { j = await pegar('https://www.googleapis.com/books/v1/volumes?' + new URLSearchParams({ q: 'intitle:' + titulo, langRestrict: 'pt', maxResults: 5, key: chave })); }
  catch (e) { const reserva = await daCasa(); if (reserva) return reserva; throw e; }
  return melhor((j.items || []).map(({ volumeInfo: v }) => ({ fonte: 'Google Books', titulo: v.title || '', descricao: semHtml(v.description),
    ano: Number(String(v.publishedDate || '').slice(0, 4)) || null, autor: v.authors?.[0] || '',
    capaUrl: (v.imageLinks?.thumbnail || '').replace('http://', 'https://') })), titulo);
}
async function buscarComicVine(titulo, ano) {
  const chave = process.env.COMIC_VINE_KEY;
  if (!chave) return null;
  const j = await pegar('https://comicvine.gamespot.com/api/search/?' + new URLSearchParams({ api_key: chave, format: 'json', resources: 'volume', query: titulo, limit: 10, field_list: 'name,start_year,deck,description,image' }));
  return melhor((j.results || []).filter(v => !ano || !v.start_year || Math.abs(v.start_year - ano) <= 1).map(v => ({ fonte: 'Comic Vine', titulo: v.name || '',
    descricao: semHtml(v.deck || v.description), ano: Number(v.start_year) || null, autor: '', capaUrl: v.image?.medium_url || '' })), titulo);
}
// Só quando o nome ou a mensagem traz o ISBN: é a consulta mais exata
async function buscarISBN(texto) {
  const isbn = String(texto).replace(/(\d)[- ](?=\d)/g, '$1').match(/\b97[89]\d{10}\b/)?.[0];
  if (!isbn) return null;
  const b = await pegar('https://brasilapi.com.br/api/isbn/v1/' + isbn);
  return { fonte: 'BrasilAPI', titulo: b.title || '', descricao: b.synopsis || '', ano: b.year || null, autor: b.authors?.[0] || '', capaUrl: b.cover_url || '', nota: 1 };
}

async function analisar({ link, textoColado = '', atual = {}, contexto = '', limpo = null }) {
  const motivos = [];
  const { driveId, driveTipo } = driveDoLink(link);
  const drive = await lerDrive(driveId).catch(() => null);
  if (drive?.erro) motivos.push('link do Drive não abriu (' + drive.erro +
    ') — conferir "qualquer pessoa com o link"');
  const nomeDrive = drive?.name || '';
  const msg = lerMensagem(textoColado);
  let tituloPista = limparTitulo(msg.titulo) || limparTitulo(nomeDrive) ||
    atual.titulo || '';
  let dentro = [], capaPagina = '';
  if (driveTipo === 'pasta') {
    try {
      dentro = await listarPasta(driveId);
      const ehObra = f => f.mimeType === 'application/pdf' || /\.(pdf|cbz|cbr|epub)$/i.test(f.name);
      let arqs = dentro.filter(ehObra);
      const sub = !arqs.length && dentro.find(f => f.mimeType === PASTA);
      if (sub) arqs = (await listarPasta(sub.id)).filter(ehObra);
      for (const a of arqs.slice(0, 2)) if (!capaPagina) capaPagina = await capaDoDrive(a, motivos);
      if (capaPagina) for (let i = motivos.length - 1; i >= 0; i--) if (motivos[i].startsWith('a capa do Drive')) motivos.splice(i, 1);
    } catch (e) { motivos.push(e.message); }
  } else if (drive?.name) capaPagina = await capaDoDrive({ id: driveId, thumbnailLink: drive.thumbnailLink }, motivos);
  const pista = [textoColado, contexto, nomeDrive, ...dentro.slice(0, 40).map(f => f.name)].join('\n');
  let anoPista = msg.ano || anoDaPista(nomeDrive);
  const cat = pontuarCategoria(pista);
  if (!cat.categoria && dentro.some(f => /\.(cbz|cbr)$/i.test(f.name))) Object.assign(cat, { categoria: 'HQs', certeza: true });
  if (/\bhqs?\b|quadrinhos/i.test(contexto)) Object.assign(cat, { categoria: /^\s*livro\b/i.test(nomeDrive) ? 'Livros' : 'HQs', certeza: true });
  let nomes = variantes(tituloPista);
  const dicaIA = limpo?.tituloLimpo ? limpo : (await ia.limparTitulosIA([{ id: 1, nome: nomeDrive || tituloPista,
    arquivos: dentro.map(f => f.name), categoriaAtual: atual.categoria, anoAtual: atual.ano || anoPista }]))?.get(1);
  if (dicaIA) {
    const certa = dicaIA.confianca === 'alta' && !dicaIA.conferir?.length;
    const nomeIA = String(dicaIA.tituloLimpo).slice(0, 200);
    nomes = [...new Set([nomeIA, ...nomes])].slice(0, 4);
    if (certa) {
      tituloPista = nomeIA;
      if (!anoPista && Number.isInteger(dicaIA.anoProvavel)) anoPista = dicaIA.anoProvavel;
      if (!cat.certeza && dicaIA.categoriaProvavel) Object.assign(cat, { categoria: dicaIA.categoriaProvavel, certeza: true });
    } else motivos.push('confira no card: a IA não teve certeza (' + nomeIA + ')');
  }
  const dica = cat.categoria === 'HQs' ? 'quadrinhos' : cat.categoria === 'Mangá Anime' ? 'mangá' : '';
  let wiki = null;
  for (const n of nomes) {
    try { wiki = await buscarWiki(n, dica); } catch (e) { motivos.push('Wikipédia não respondeu (' + e.message + ')'); break; }
    if (wiki) break;
  }
  if (wiki && !cat.certeza) Object.assign(cat, { categoria: wiki.categoria, certeza: true });
  const idi = idiomaDaPista([textoColado, nomeDrive].join('\n'));

  // Fonte certa pela categoria; em dúvida, tenta as duas famílias.
  let candidatos = [];
  const tentar = async fn => { try { candidatos.push(...await fn()); }
    catch { motivos.push('uma fonte não respondeu; seguiu sem ela'); } };
  if (cat.categoria === 'Animes') { await tentar(() => buscarKitsu(tituloPista, 'anime')); if (!escolher(candidatos, tituloPista, anoPista)) await tentar(() => buscarShikimori(tituloPista, 'animes')); }
  else if (cat.categoria === 'Mangá Anime') {
    await tentar(() => buscarMangaDex(tituloPista));
    if (!escolher(candidatos, tituloPista, anoPista))
      await tentar(() => buscarKitsu(tituloPista, 'manga'));
    if (!escolher(candidatos, tituloPista, anoPista))
      await tentar(() => buscarShikimori(tituloPista, 'mangas'));
    if (!escolher(candidatos, tituloPista, anoPista))
      await tentar(() => buscarOpenLibrary(tituloPista));
  } else if (cat.categoria === 'Livros') {
    await tentar(() => buscarOpenLibrary(tituloPista));
  } else if (!cat.categoria) {
    await tentar(() => buscarMangaDex(tituloPista));
    await tentar(() => buscarOpenLibrary(tituloPista));
  }
  else if (cat.categoria === 'Séries') await tentar(() => buscarTVMaze(tituloPista));
  // Filmes: sem fonte externa por enquanto (as boas pedem chave).

  let vencedor = escolher(candidatos, tituloPista, anoPista);
  if (!vencedor) {
    const curto = tituloPista.split(/\s[-–:]\s/)[0].trim();
    if (cat.categoria === 'Mangá Anime' && curto && curto !== tituloPista && curto.length >= 3) {
      await tentar(() => buscarMangaDex(curto));
      await tentar(() => buscarKitsu(curto, 'manga'));
      await tentar(() => buscarOpenLibrary(curto));
      vencedor = escolher(candidatos, curto, anoPista);
    }
  }
  if (vencedor && !vencedor.capaUrl) {
    const comCapa = candidatos.find(c => c.capaUrl && (parecido(c.titulo, tituloPista) >= 0.4 || (c.autor && norm(textoColado).includes(norm(c.autor)))));
    if (comCapa) vencedor = { ...vencedor, capaUrl: comCapa.capaUrl };
  }
  if (!vencedor && !wiki && tituloPista)
    motivos.push('nenhuma fonte casou com certeza: "' + tituloPista + '"');

  // Só campo vazio. Manual do Mestre nunca é sobrescrito (item 8).
  const preencher = {};
  const vazio = k => !String(atual[k] || '').trim();
  if (vencedor) {
    if (vazio('titulo')) preencher.titulo = vencedor.titulo;
    if (vazio('descricao') && vencedor.descricao)
      preencher.descricao = vencedor.descricao.slice(0, 2000);
    if (vazio('capaUrl') && !atual.temCapa && vencedor.capaUrl)
      preencher.capaUrl = vencedor.capaUrl;
    if (!atual.ano && vencedor.ano) preencher.ano = vencedor.ano;
    if (vazio('autor') && vencedor.autor) preencher.autor = vencedor.autor;
  }
  if (cat.certeza && (vazio('categoria') || atual.categoriaRobo))
    preencher.categoria = cat.categoria;
  if (idi.idioma && (vazio('idioma') || atual.idiomaRobo))
    preencher.idioma = idi.idioma;

  if (vencedor?.chave && !msg.descricao && !preencher.descricao && vazio('descricao')) {
    const d = await descricaoDoLivro(vencedor.chave);
    if (d) preencher.descricao = d;
  }
  // O que veio na mensagem vale mais que o que o robô achou na internet
  if (vazio('titulo') && msg.titulo) preencher.titulo = limparTitulo(msg.titulo);
  if (vazio('titulo') && !preencher.titulo && tituloPista) preencher.titulo = tituloPista;
  if (vazio('descricao') && msg.descricao) preencher.descricao = msg.descricao;
  if (msg.ano) preencher.ano = msg.ano;
  if (msg.autor) preencher.autor = msg.autor;
  // Português primeiro; ano da pasta; capa da própria edição
  if (wiki && vazio('descricao') && !msg.descricao) preencher.descricao = wiki.descricao.slice(0, 2000);
  if (!preencher.ano && anoPista) preencher.ano = anoPista;
  if (anoPista) preencher.ano = anoPista;
  if (!atual.temCapa) {
    if (capaPagina) { preencher.capa = capaPagina; delete preencher.capaUrl; }
    else if (!preencher.capaUrl && wiki?.capaUrl) preencher.capaUrl = wiki.capaUrl;
  }
  if (cat.categoria && vazio('categoria')) preencher.categoria = cat.categoria;
  if (wiki && wiki.nota < 0.8) motivos.push('confira a sinopse: veio de "' + wiki.titulo + '"');
  const consultar = async (nome, fn) => { try { return await fn(); }
    catch (e) { motivos.push(nome + ' não respondeu' + (/^\d+$/.test(e.message) ? ' (código ' + e.message + ')' : '')); return null; } };
  const isbn = await consultar('BrasilAPI', () => buscarISBN([textoColado, nomeDrive].join(' ')));
  const google = tituloPista ? await consultar('Google Books', async () => { for (const n of nomes.slice(0, 2)) { const x = await buscarGoogle(n); if (x) return x; } return null; }) : null;
  const vine = tituloPista && preencher.categoria !== 'Livros' && cat.categoria === 'HQs'
    ? await consultar('Comic Vine', () => buscarComicVine(nomes[0] || tituloPista, anoPista)) : null;
  // Ordem da sinopse: mensagem, ISBN, Wikipédia, Google Books, outras, Comic Vine (inglês)
  const sinopse = isbn?.descricao ? isbn : wiki?.descricao ? null : google?.descricao ? google : !preencher.descricao && vine?.descricao ? vine : null;
  if (sinopse && vazio('descricao') && !msg.descricao) {
    preencher.descricao = sinopse.descricao.slice(0, 2000);
    if (sinopse === vine) motivos.push('sinopse em inglês (Comic Vine): confira');
  }
  const extra = isbn || google || vine;
  if (extra) {
    if (!preencher.ano && !atual.ano && extra.ano) preencher.ano = extra.ano;
    if (!preencher.autor && vazio('autor') && extra.autor) preencher.autor = extra.autor;
    if (!atual.temCapa && !preencher.capa && !preencher.capaUrl) {
      const capa = [isbn, google, vine].find(x => x?.capaUrl?.startsWith('https://'));
      if (capa) preencher.capaUrl = capa.capaUrl;
    }
  }
  const achou = [isbn, google, vine].filter(Boolean).map(x => x.fonte);
  if (achou.length) { const i = motivos.findIndex(m => m.startsWith('nenhuma fonte casou')); if (i >= 0) motivos.splice(i, 1); }
  const semDesc = !(preencher.descricao || atual.descricao), semAno = !(preencher.ano || atual.ano);
  if (tituloPista && (semDesc || semAno)) {
    const web = await ia.buscarDescricaoIA(tituloPista, preencher.categoria || atual.categoria);
    const casa = t => [t, ...t.split(/\s*[|–—:]\s*|\s+-\s+/)].some(p => nomes.some(n => parecido(p, n) >= 0.8));
    const boas = (web?.resultados || []).filter(r => casa(r.titulo)).slice(0, 3);
    const resumo = boas.length ? await ia.resumirIA(tituloPista, boas.map(r => r.trecho)) : null;
    if (resumo?.descricao && semDesc) { preencher.descricao = resumo.descricao; motivos.push('descrição resumida da web, confira: ' + boas[0].url); }
    if (resumo?.ano && semAno) { preencher.ano = resumo.ano; motivos.push('ano achado na web, confira'); }
    if (web && !boas.length) motivos.push('a busca na web não casou com o título');
  }
  const falta = [!(preencher.descricao || atual.descricao) && 'descrição', !(preencher.capa || preencher.capaUrl || atual.temCapa) && 'capa',
    !(preencher.categoria || atual.categoria) && 'categoria'].filter(Boolean);
  if (falta.length) motivos.push('faltou ' + falta.join(', '));
  if (tituloPista && !atual.titulo) preencher.titulo = tituloPista;
  const morto = !!drive?.erro;
  return {
    preencher, driveId, driveTipo, nomeDrive, textoColado,
    sugestao: vencedor ? { titulo: vencedor.titulo, fonte: vencedor.fonte } : null,
    robo: {
      estado: morto || !(vencedor || wiki || achou.length) ? 'duvida' : 'ok',
      fonte: vencedor?.fonte || '', confianca: vencedor ? 'alta' : 'baixa',
      prova: wiki && wiki.nota >= 0.8 ? 'Wikipédia: "' + wiki.titulo + '"' : vencedor ? vencedor.fonte + ': "' + vencedor.titulo + '"' +
        (vencedor.ano ? ' (' + vencedor.ano + ')' : '') : '',
      motivos, quando: new Date()
    }
  };
}
module.exports.analisar = analisar;
module.exports.obrasDaPasta = obrasDaPasta;
module.exports.lerMensagem = lerMensagem;
module.exports.agrupar = agrupar;
