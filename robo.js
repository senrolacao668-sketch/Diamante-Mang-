'use strict';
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
  const pasta = String(link).match(/drive\.google\.com\/drive\/folders\/([\w-]+)/);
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
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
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
    for (const w of palavras) if (t.includes(' ' + w + ' ') || t.includes(w)) p[cat] += peso;
  };
  soma('Mangá Anime', ['manga', 'capitulo', 'cap ', 'scan'], 3);
  soma('Livros', ['livro', 'romance', 'apostila', 'ebook', 'autor'], 3);
  soma('HQs', ['hq', 'quadrinhos', 'gibi', 'comic'], 3);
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
async function analisar({ link, textoColado = '', atual = {} }) {
  const motivos = [];
  const { driveId, driveTipo } = driveDoLink(link);
  const drive = await lerDrive(driveId).catch(() => null);
  if (drive?.erro) motivos.push('link do Drive não abriu (' + drive.erro +
    ') — conferir "qualquer pessoa com o link"');
  const nomeDrive = drive?.name || '';
  const msg = lerMensagem(textoColado);
  const tituloPista = limparTitulo(msg.titulo) || limparTitulo(nomeDrive) ||
    atual.titulo || '';
  const pista = [textoColado, nomeDrive, link].join('\n');
  const anoPista = msg.ano || anoDaPista(nomeDrive);
  const cat = pontuarCategoria(pista);
  const idi = idiomaDaPista(pista);

  // Fonte certa pela categoria; em dúvida, tenta as duas famílias.
  let candidatos = [];
  const tentar = async fn => { try { candidatos.push(...await fn()); }
    catch { motivos.push('uma fonte não respondeu; seguiu sem ela'); } };
  if (cat.categoria === 'Animes') { await tentar(() => buscarKitsu(tituloPista, 'anime')); if (!escolher(candidatos, tituloPista, anoPista)) await tentar(() => buscarShikimori(tituloPista, 'animes')); }
  else if (cat.categoria === 'Mangá Anime' || cat.categoria === 'HQs') {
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
    if (curto && curto !== tituloPista && curto.length >= 3) {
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
  if (!vencedor && tituloPista)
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
  if (!preencher.capaUrl && vazio('capaUrl') && !atual.temCapa &&
      drive?.thumbnailLink)
    preencher.capaUrl = drive.thumbnailLink.replace(/=s\d+$/, '=s512');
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
  const morto = !!drive?.erro;
  return {
    preencher, driveId, driveTipo, nomeDrive, textoColado,
    sugestao: vencedor ? { titulo: vencedor.titulo, fonte: vencedor.fonte } : null,
    robo: {
      estado: morto || !vencedor ? 'duvida' : 'ok',
      fonte: vencedor?.fonte || '', confianca: vencedor ? 'alta' : 'baixa',
      prova: vencedor ? vencedor.fonte + ': "' + vencedor.titulo + '"' +
        (vencedor.ano ? ' (' + vencedor.ano + ')' : '') : '',
      motivos, quando: new Date()
    }
  };
}
module.exports.analisar = analisar;
module.exports.lerMensagem = lerMensagem;
