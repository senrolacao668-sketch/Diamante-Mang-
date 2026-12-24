const $ = id => document.getElementById(id);

// ===== CONTEÚDOS =====
const API = '/api/conteudos';
// Cada item: {id, titulo, descricao, capa, idioma, categoria, link, destaque}
let conteudos = [];

// ===== LIGUE AQUI =====
// ===== LEITOR (preview do Drive dentro do site) =====
function analisarDrive(link) {
  const texto = String(link || '');
  let m = texto.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (m) return { tipo: 'arquivo', id: m[1] };
  m = texto.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/);
  if (m) return { tipo: 'pasta', id: m[1] };
  m = texto.match(/drive\.google\.com\/open\?id=([\w-]+)/);
  if (m) return { tipo: 'arquivo', id: m[1] };
  return null;
}
let leitorEl = null, livro = null;
const BOTAO = 'background:linear-gradient(135deg,#7b2ff7,#00c2ff);color:#fff;font-weight:700;border:0;padding:10px 14px;border-radius:999px;font-size:14px';
function botaoLeitor(texto, acao) {
  const b = el('button', '', texto);
  b.style.cssText = BOTAO; b.onclick = acao;
  return b;
}
function fecharLeitor() {
  Narracao.parar();
  if (livro) { livro.destroy(); livro = null; }
  if (leitorEl) { leitorEl.remove(); leitorEl = null; }
  document.body.style.overflow = '';
}
// Moldura de leitura: devolve a área do meio
function moldura(titulo, voltarPara) {
  fecharLeitor();
  leitorEl = el('div', 'leitor');
  leitorEl.style.cssText = 'position:fixed;inset:0;z-index:200;background:#0b1026;display:flex;flex-direction:column;height:100dvh';
  const barra = el('div');
  barra.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;background:#141b3d';
  const nome = el('b', '', titulo || 'Lendo');
  nome.style.cssText = 'flex:1;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center';
  const tela = leitorEl;
  barra.append(botaoLeitor('⬅ Voltar', voltarPara || fecharLeitor), nome, botaoLeitor('⛶ Tela Cheia', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else tela.requestFullscreen?.();
  }));
  const area = el('div');
  area.style.cssText = 'flex:1;min-height:0;overflow:auto;color:#fff';
  leitorEl.append(barra, area);
  document.body.append(leitorEl);
  document.body.style.overflow = 'hidden';
  return area;
}
function previa(area, arquivo) {
  const quadro = document.createElement('iframe');
  quadro.src = 'https://drive.google.com/file/d/' + encodeURIComponent(arquivo) + '/preview';
  quadro.allow = 'autoplay; fullscreen';
  quadro.setAttribute('allowfullscreen', '');
  quadro.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#fff';
  area.replaceChildren(quadro);
}
function script(src) {
  return new Promise((ok, falha) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => { s.remove(); falha(new Error('Sem conexão.')); };
    document.head.append(s);
  });
}
async function abrirEpub(area, url) {
  await script('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
  await script('https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js');
  const r = await fetch(url);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Não consegui baixar o EPUB.');
  const dados = await r.arrayBuffer();
  if (!area.isConnected) return; // a pessoa já fechou
  const pagina = el('div');
  pagina.style.cssText = 'flex:1;min-height:0;background:#fff';
  const barra = el('div');
  barra.style.cssText = 'display:flex;justify-content:space-between;padding:10px 12px;background:#141b3d';
  barra.append(botaoLeitor('◀ Anterior', () => tela.prev()), botaoLeitor('Próxima ▶', () => tela.next()));
  area.style.cssText += ';display:flex;flex-direction:column';
  area.replaceChildren(pagina, barra);
  livro = ePub(dados);
  const tela = livro.renderTo(pagina, { width: '100%', height: '100%' });
  await tela.display();
}
async function abrirConteudo(item, filho, voltarPara) {
  const titulo = filho ? filho.nome : item.titulo;
  const area = moldura(titulo, voltarPara);
  area.textContent = 'Abrindo...';
  const q = filho ? '?' + new URLSearchParams({ item: filho.item, s: filho.s }) : '';
  try {
    const r = await fetch(`/api/leitor/${item.id}${q}`);
    const d = await r.json();
    if (!area.isConnected) return;
    if (!r.ok) {
      // Sem a chave, arquivo comum continua abrindo como antes
      const direto = filho ? filho.item : analisarDrive(item.link).tipo === 'arquivo' && analisarDrive(item.link).id;
      if (r.status === 503 && direto) return previa(area, direto);
      throw new Error(d.erro);
    }
    if (d.tipo === 'previa') return previa(area, d.arquivo);
    if (d.tipo === 'epub') return await abrirEpub(area, `/api/epub/${item.id}${q}`);
    mostrarCapitulos(item, titulo, d.itens, voltarPara);
  } catch (e) { if (area.isConnected) area.textContent = e.message || 'Não consegui abrir.'; }
}
function mostrarCapitulos(item, titulo, itens, voltarPara) {
  const area = moldura(titulo, voltarPara);
  if (!itens.length) return area.textContent = 'Pasta vazia.';
  if (itens.length === 1) return abrirConteudo(item, itens[0], voltarPara); // um só: abre direto
  const voltarAqui = () => mostrarCapitulos(item, titulo, itens, voltarPara);
  itens.forEach(filho => {
    const b = botaoLeitor(filho.nome, () => abrirConteudo(item, filho, voltarAqui));
    b.style.cssText += ';display:block;width:calc(100% - 24px);margin:10px 12px;text-align:left';
    area.append(b);
  });
}
function aoLer(item) {
  try { const pr = JSON.parse(localStorage.getItem('dm-progresso')) || {};
    pr[item.id] = Date.now(); localStorage.setItem('dm-progresso', JSON.stringify(pr)); } catch {}
  if (analisarDrive(item.link)) return abrirConteudo(item);
  if (/^https?:\/\//i.test(item.link)) window.open(item.link, '_blank', 'noopener');
  else avisar('Este conteúdo está sem link.');
}
// ===== fim do leitor =====

// Tela de carregamento com a mascote. A porcentagem é uma estimativa por etapa
let ultimoPct = 0, ultimoQuando = 0;
function carregando(area, passo) {
  const piso = t => /Preparando os/.test(t) ? 70 : /Lendo/.test(t) ? 40 : 8;
  const tela = el('div'), nome = el('b', '', '💎 DIAMANTE MANGÁ'), titulo = el('b', '', 'Carregando sua narração…'),
    rotulo = el('span', '', passo), trilho = el('div'), luz = el('div'), num = el('b');
  tela.style.cssText = 'position:relative;height:100%;display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 18px 20px;box-sizing:border-box;color:#fff;text-shadow:0 0 8px #000;background:#060a2a url(/img/carregando.jpg) center top/cover';
  nome.style.cssText = 'position:absolute;top:8%;right:2%;width:33%;text-align:center;font-size:20px;color:#ffd21f';
  titulo.style.cssText = 'font-size:19px;margin-top:auto';
  trilho.style.cssText = 'position:relative;flex:none;width:100%;height:28px;border-radius:99px;border:2px solid #00c2ff;overflow:hidden;background:#060a2a';
  luz.style.cssText = 'height:100%;background:repeating-linear-gradient(120deg,#00c2ff 0 12px,#2b6cff 12px 24px);transition:width .3s';
  num.style.cssText = 'position:absolute;inset:0;text-align:center;line-height:28px';
  trilho.append(luz, num); tela.append(nome, titulo, rotulo, trilho); area.replaceChildren(tela);
  let pct = Math.max(piso(passo), Date.now() - ultimoQuando < 1500 ? ultimoPct : 0);
  const pintar = () => { luz.style.width = pct + '%'; num.textContent = Math.round(pct) + '%'; ultimoPct = pct; ultimoQuando = Date.now(); };
  pintar();
  const relogio = setInterval(() => {
    if (!tela.isConnected) return clearInterval(relogio);
    pct += (95 - pct) * .03; pintar();
  }, 300);
  return novo => { rotulo.textContent = novo; pct = Math.max(pct, piso(novo)); pintar(); };
}

// ===== narração: abre o livro e marca o trecho que está sendo lido =====
const Narracao = (() => {
  let trechos = [], i = 0, vez = 0, audio = null, prox = null, tocando = false, aoMudar = () => {}, chave = '', borda = {};
  let voz = localStorage.getItem('vozNarracao') || 'pt-BR-FranciscaNeural', velocidade = 0;
  async function buscar(n) {
    const r = await fetch('/api/narracao', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: trechos[n].textContent, voz: trechos[n].dataset.voz || voz, velocidade }) });
    if (!r.ok) throw new Error('voz');
    return URL.createObjectURL(await r.blob());
  }
  function calar() { vez++; if (audio) { audio.pause(); URL.revokeObjectURL(audio.src); audio = null; } }
  function marcar() {
    trechos.forEach((t, n) => t.style.cssText = n === i ? 'background:#ffe066;color:#111;border-bottom:3px solid #e08a00' : '');
    trechos[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
    try { localStorage.setItem(chave, i); } catch {}
  }
  async function tocar() {
    calar(); const minha = vez; tocando = true; marcar(); aoMudar(true);
    try {
      const url = await (prox?.n === i ? prox.p : buscar(i));
      if (minha !== vez) return;
      prox = i + 1 < trechos.length ? { n: i + 1, p: buscar(i + 1) } : null;
      prox?.p.catch(() => {});
      audio = new Audio(url);
      audio.onended = () => { if (i + 1 < trechos.length) { i++; tocar(); } else { tocando = false; aoMudar(false); borda.fim?.(); } };
      await audio.play();
      borda.tocou?.();
    } catch { if (minha === vez) { borda.tocou?.(); prox = null; tocando = false; aoMudar(false); avisar('A voz não respondeu. Toque em ▶ de novo.'); } }
  }
  return {
    definirVoz(v) { voz = v; prox = null; localStorage.setItem('vozNarracao', v); },
    vozAtual: () => voz,
    abrir(lista, nome, mudou, extra = {}) { trechos = lista; chave = nome; aoMudar = mudou; borda = extra; prox = null;
      i = Math.min(extra.inicio ?? (Number(localStorage.getItem(nome)) || 0), lista.length - 1); tocar(); },
    ir(n) { i = Math.max(0, Math.min(trechos.length - 1, n)); tocar(); },
    passo(d) {
      if (i + d < 0 && borda.antes) return borda.antes();
      if (i + d >= trechos.length && borda.fim) return borda.fim();
      this.ir(i + d);
    },
    alternar() {
      if (tocando) { tocando = false; if (audio) audio.pause(); else calar(); aoMudar(false); }
      else if (audio?.paused && !audio.ended) { tocando = true; audio.play(); aoMudar(true); }
      else tocar();
    },
    velocidade(v) { velocidade = v; prox = null; if (tocando) tocar(); else calar(); },
    parar() { calar(); tocando = false; prox = null; },
  };
})();
// Parágrafos do EPUB na ordem correta do livro
async function paragrafosDoEpub(url) {
  await script('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
  const resp = await fetch(url);
  if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).erro || 'Não consegui baixar o livro.');
  const zip = await JSZip.loadAsync(await resp.arrayBuffer());
  const xml = async (n, tipo = 'application/xml') => new DOMParser().parseFromString(await zip.file(n).async('string'), tipo);
  const opf = (await xml('META-INF/container.xml')).querySelector('rootfile').getAttribute('full-path');
  const doc = await xml(opf), itens = {};
  doc.querySelectorAll('manifest > item').forEach(x => itens[x.getAttribute('id')] = x.getAttribute('href'));
  const lista = [];
  for (const ref of doc.querySelectorAll('spine > itemref')) {
    const caminho = new URL(itens[ref.getAttribute('idref')], 'http://z/' + opf).pathname.slice(1);
    const pag = await xml(decodeURIComponent(caminho), 'text/html');
    const sel = 'p,h1,h2,h3,h4,li,blockquote,div';
    pag.body.querySelectorAll(sel).forEach(e => {
      const t = e.textContent.replace(/\s+/g, ' ').trim();
      if (t && !e.querySelector(sel)) lista.push(t);
    });
  }
  return lista;
}
function fatiar(texto) {
  const partes = []; let atual = '';
  for (const p of texto.match(/[^.!?…]+[.!?…]*["”']?\s*/g) || [texto])
    for (const f of p.match(/.{1,300}(\s|$)|.{1,300}/g) || []) {
      if (atual && (atual + f).length > 240) { partes.push(atual); atual = ''; }
      atual += f;
    }
  if (atual.trim()) partes.push(atual);
  return partes;
}
async function ouvirPdf(area, url, chave) {
  const BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
  await script(BASE + 'pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
  let doc;
  try {
    doc = await pdfjsLib.getDocument({ url, isEvalSupported: false, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1048576 }).promise;
  } catch (e) {
    const motivo = await fetch(url, { headers: { Range: 'bytes=0-0' } }).then(r => r.ok ? null : r.json()).catch(() => null);
    throw new Error(e.status === 415 ? 'Este arquivo não é PDF nem EPUB.' : motivo?.erro || 'Não consegui abrir o PDF. Tente de novo.');
  }
  if (!area.isConnected) return doc.destroy();
  const texto = el('div'), barra = el('div'), paginas = el('div'), numero = el('b');
  texto.style.cssText = 'flex:1;min-height:0;overflow:auto;background:#fdf8ec;color:#1c1a17;padding:18px;font:18px/1.7 Georgia,serif';
  barra.style.cssText = paginas.style.cssText = 'display:flex;justify-content:space-around;align-items:center;gap:6px;padding:8px;background:#141b3d';
  let pagina = 1, pedido = 0;
  try { pagina = Math.min(Number(localStorage.getItem(chave + '-pag')) || 1, doc.numPages); } catch {}
  const play = botaoLeitor('⏸', () => Narracao.alternar());
  const vel = el('select');
  [['Lenta', -20], ['Normal', 0], ['Rápida', 25]].forEach(([n, v]) => vel.add(new Option(n, v, v === 0, v === 0)));
  vel.onchange = () => Narracao.velocidade(Number(vel.value));
  barra.append(botaoLeitor('⏮', () => Narracao.passo(-1)), play, botaoLeitor('⏭', () => Narracao.passo(1)), vel);
  paginas.append(botaoLeitor('◀ Página', () => ir(pagina - 1)), numero, botaoLeitor('Página ▶', () => ir(pagina + 1)));
  area.style.cssText += ';display:flex;flex-direction:column';
  area.replaceChildren(texto, paginas, barra);
  // Lê uma página por vez; "sentido" serve para pular páginas sem texto
  async function ir(n, sentido = 1, vazias = 0, inicio = 0) {
    if (n < 1 || n > doc.numPages) return;
    const meu = ++pedido;
    Narracao.parar(); play.textContent = '▶';
    pagina = n; numero.textContent = `${n} / ${doc.numPages}`; texto.textContent = 'Lendo a página...';
    try {
      const p = await doc.getPage(n), c = await p.getTextContent();
      p.cleanup();
      if (meu !== pedido || !area.isConnected) return;
      const corrido = c.items.map(x => (x.str || '') + (x.hasEOL ? '\n' : '')).join('')
        .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim();
      try { localStorage.setItem(chave + '-pag', n); } catch {}
      if (!/\p{L}{2}/u.test(corrido)) {
        texto.textContent = 'Esta página não tem texto (é imagem).';
        if (vazias < 5) return ir(n + sentido, sentido, vazias + 1, inicio);
        texto.textContent = 'Várias páginas sem texto: este PDF parece ser só imagem. A leitura de imagem é a próxima frente.';
        return;
      }
      const trechos = fatiar(corrido).map((t, k) => {
        const s = el('span', '', t); s.onclick = () => Narracao.ir(k); return s;
      });
      texto.replaceChildren(...trechos); texto.scrollTop = 0;
      let salvo = 0;
      try { salvo = Number(localStorage.getItem(chave)) || 0; if (inicio === 0) localStorage.removeItem(chave); } catch {}
      Narracao.abrir(trechos, chave, on => play.textContent = on ? '⏸' : '▶', {
        inicio: inicio === null ? salvo : inicio,
        fim: () => ir(pagina + 1),
        antes: () => ir(pagina - 1, -1, 0, 1e9),
      });
    } catch { if (meu === pedido) texto.textContent = 'Falha ao ler a página. Toque em Página ▶ ou ◀.'; }
  }
  await ir(pagina, 1, 0, null); // continua de onde parou
}
async function aoOuvir(item, filho, voltarPara) {
  const area = moldura(filho ? filho.nome : item.titulo, voltarPara);
  const gibi = /mang|hq|gibi|anime/i.test(item.categoria);
  carregando(area, gibi ? 'Abrindo o gibi…' : 'Preparando o livro…');
  const q = filho ? '?' + new URLSearchParams({ item: filho.item, s: filho.s }) : '';
  try {
    const r = await fetch(`/api/leitor/${item.id}${q}`), d = await r.json();
    if (!r.ok) throw new Error(d.erro);
    if (d.tipo === 'pasta') {
      // Em gibi, pastas de volume também entram na escolha
      const livros = d.itens.filter(x => /\.(epub|pdf)$/i.test(x.nome) || (gibi && !/\.(jpe?g|png|webp|gif|txt|docx?|zip|rar|cbz|cbr)$/i.test(x.nome)));
      if (livros.length === 1) return aoOuvir(item, livros[0], voltarPara);
      const lista = () => aoOuvir(item, filho, voltarPara);
      if (livros.length) return area.replaceChildren(...livros.map(x => {
        const b = botaoLeitor(x.nome, () => aoOuvir(item, x, lista));
        b.style.cssText += ';display:block;width:calc(100% - 24px);margin:10px 12px';
        return b;
      }));
    }
    if (d.tipo === 'previa' && gibi) return window.narrarBaloes(item, filho, voltarPara);
    if (d.tipo === 'previa') return await ouvirPdf(area, `/api/pdf/${item.id}${q}`, `dm-ouvir-${item.id}-${filho?.item || ''}`);
    if (d.tipo !== 'epub') throw new Error('Não achei livro EPUB ou PDF aqui.');
    const paragrafos = await paragrafosDoEpub(`/api/epub/${item.id}${q}`);
    if (!area.isConnected) return;
    if (!paragrafos.length) throw new Error('Não achei texto neste livro.');
    const texto = el('div'), trechos = [];
    texto.style.cssText = 'flex:1;min-height:0;overflow:auto;background:#fdf8ec;color:#1c1a17;padding:18px;font:18px/1.7 Georgia,serif';
    paragrafos.forEach(p => {
      const par = el('p'); par.style.marginBottom = '12px';
      fatiar(p).forEach(t => {
        const span = el('span', '', t), n = trechos.length;
        span.onclick = () => Narracao.ir(n);
        trechos.push(span); par.append(span);
      });
      texto.append(par);
    });
    const barra = el('div');
    barra.style.cssText = 'display:flex;justify-content:space-around;align-items:center;gap:6px;padding:10px;background:#141b3d';
    const play = botaoLeitor('⏸', () => Narracao.alternar());
    const vel = el('select');
    [['Lenta', -20], ['Normal', 0], ['Rápida', 25]].forEach(([n, v]) => vel.add(new Option(n, v, v === 0, v === 0)));
    vel.onchange = () => Narracao.velocidade(Number(vel.value));
    barra.append(botaoLeitor('⏮', () => Narracao.passo(-1)), play, botaoLeitor('⏭', () => Narracao.passo(1)), vel);
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(texto, barra);
    Narracao.abrir(trechos, `dm-ouvir-${item.id}-${filho?.item || ''}`, on => play.textContent = on ? '⏸' : '▶');
  } catch (e) { if (area.isConnected) area.textContent = e.message || 'Não consegui abrir.'; }
}

function aoMicrofone() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return avisar('Este navegador não tem pesquisa por voz.');
  const r = new R(); r.lang = 'pt-BR';
  r.onresult = e => { $('busca').value = e.results[0][0].transcript.replace(/\.$/, ''); mostrar(); };
  r.onerror = () => avisar('Não ouvi. Libere o microfone e tente de novo.');
  r.start(); avisar('Fale o nome do livro...');
}
// ======================

const categorias = [['Mangá Anime','📖'],['Filmes','🎬'],['Séries','📺'],['Livros','📚'],['HQs','💥'],['Animes','🎮']];
let categoria = '', aba = 'inicio', tempo;
let favoritos = [];
try { favoritos = JSON.parse(localStorage.getItem('dm-fav')) || []; } catch {}

function avisar(texto) {
  $('aviso').textContent = texto;
  clearTimeout(tempo);
  tempo = setTimeout(() => $('aviso').textContent = '', 2500);
}
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto) e.textContent = texto;
  return e;
}
const ehNovo = i => Date.now() - parseInt(i.id.slice(0, 8), 16) * 1000 < 14 * 864e5;
function capaDe(item) {
  const c = el('div', 'capa', item.capa ? '' : 'Sem capa');
  if (item.capa) c.style.backgroundImage = `url("${item.capa.startsWith('data:') ? item.capa : encodeURI(item.capa)}")`;
  return c;
}
function cartao(item, grande) {
  const a = el('article', grande ? 'mini topo-novo' : 'mini'), capa = capaDe(item);
  if (ehNovo(item)) capa.append(el('span', 'selo', 'NOVO'));
  a.append(capa, el('h3', '', item.titulo));
  a.onclick = () => detalhes(item);
  return a;
}
let ficha = null;
function detalhes(item) {
  ficha?.remove();
  ficha = el('div', 'ficha');
  const acoes = el('div', 'fichaAcoes');
  const botao = (texto, acao) => { const b = botaoLeitor(texto, acao); acoes.append(b); return b; };
  botao('▶ Ler', () => aoLer(item));
  botao('🎧 Ouvir', () => aoOuvir(item));
  const fav = botao('', () => {
    favoritos = favoritos.includes(item.id) ? favoritos.filter(x => x !== item.id) : [...favoritos, item.id];
    salvarFav(); pintar(); mostrar();
  });
  const pintar = () => fav.textContent = favoritos.includes(item.id) ? '★ Nos favoritos' : '☆ Favoritar';
  pintar();
  if (aba === 'biblioteca') botao('🗑️ Tirar', () => {
    favoritos = favoritos.filter(x => x !== item.id); salvarFav();
    const pr = progresso(); delete pr[item.id];
    try { localStorage.setItem('dm-progresso', JSON.stringify(pr)); } catch {}
    ficha.remove(); mostrar();
  });
  botao('⬅ Voltar', () => ficha.remove());
  ficha.append(capaDe(item), el('h2', '', item.titulo),
    el('small', '', [item.ano, item.idioma, item.categoria].filter(Boolean).join(' | ')),
    el('p', '', item.descricao || 'Sem descrição.'), acoes);
  document.body.append(ficha);
}
const salvarFav = () => { try { localStorage.setItem('dm-fav', JSON.stringify(favoritos)); } catch {} };
function progresso() { try { return JSON.parse(localStorage.getItem('dm-progresso')) || {}; } catch { return {}; } }
function mostrar() {
  const busca = $('busca').value.trim().toLowerCase(), pr = progresso();
  const filtrados = conteudos.filter(c =>
    (!categoria || c.categoria === categoria) &&
    (aba !== 'favoritos' || favoritos.includes(c.id)) &&
    (aba !== 'biblioteca' || favoritos.includes(c.id) || pr[c.id]) &&
    c.titulo.toLowerCase().includes(busca));
  const principal = aba === 'inicio' && !busca ? (filtrados.find(c => c.destaque) || filtrados[0]) : null;
  $('destaque').replaceChildren(...(principal ? [cartao(principal, true)] : []));
  $('lista').replaceChildren(...filtrados.map(c => cartao(c)));
  if (!filtrados.length) $('lista').append(el('p', 'vazio', 'Nada aqui ainda.'));
}

categorias.forEach(([nome, icone]) => {
  const b = el('button');
  b.append(el('i', '', icone), nome);
  b.onclick = () => {
    categoria = categoria === nome ? '' : nome;
    [...$('cats').children].forEach(x => x.classList.toggle('on', x === b && !!categoria));
    mostrar();
  };
  $('cats').append(b);
});
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  if (b.dataset.aba === 'config') return abrirConfig();
  aba = b.dataset.aba;
  if (aba === 'inicio') {
    categoria = ''; $('busca').value = '';
    [...$('cats').children].forEach(x => x.classList.remove('on'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  $('titulo').firstChild.textContent = aba === 'favoritos' ? '⭐ Favoritos'
    : aba === 'biblioteca' ? '📚 Minha Biblioteca' : '⭐ Mais Populares';
  mostrar();
});
let amostra = null;
function abrirConfig() {
  const fundo = el('div'); fundo.style.cssText = 'position:fixed;inset:0;background:rgba(2,6,30,.94);z-index:60;overflow:auto;padding:18px';
  const caixa = el('div'); caixa.style.cssText = 'background:#0a1440;border:2px solid #2b6cff;border-radius:18px;padding:20px;width:100%;max-width:440px;margin:auto;color:#fff';
  caixa.append(el('h2', '', '⚙️ Configurações'));
  caixa.append(el('p', '', '🎙️ Escolha seu narrador:'));
  const vozes = [
    ['pt-BR-FranciscaNeural', 'Francisca', 'Português do Brasil (BR)'],
    ['pt-BR-AntonioNeural', 'Antonio', 'Português do Brasil (BR)'],
    ['pt-PT-RaquelNeural', 'Raquel', 'Português de Portugal (PT)'],
    ['pt-PT-DuarteNeural', 'Duarte', 'Português de Portugal (PT)'],
    ['pt-BR-ThalitaMultilingualNeural', 'Thalita', 'Português do Brasil, nova'],
    ['en-US-AvaMultilingualNeural', 'Ava', 'Multilíngue, fala português'],
    ['en-US-AndrewMultilingualNeural', 'Andrew', 'Multilíngue, fala português'],
  ];
  vozes.forEach(([id, nome, origem]) => {
    const linha = el('div');
    linha.style.cssText = 'display:flex;align-items:center;gap:10px;background:#101c55;border-radius:14px;padding:12px;margin:8px 0';
    const play = el('button', '', '▶');
    play.style.cssText = 'width:48px;height:48px;border-radius:50%;border:0;background:#f5b301;font-size:20px;color:#111;flex:none';
    play.onclick = async () => {
      if (play._audio && !play._audio.paused) { play._audio.pause(); play.textContent = '▶'; return; }
      if (play._audio && play._audio.paused && play._audio.currentTime > 0) {
        play._audio.play(); play.textContent = '⏸'; return; }
      play.textContent = '…';
      try {
        const r = await fetch('/api/narracao', { method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ texto: 'Olá! Eu sou ' + nome + ', e essa aqui é a minha voz. Vou narrar seus livros no Diamante Mangá.', voz: id }) });
        if (!r.ok) throw new Error('voz');
        const url = URL.createObjectURL(await r.blob());
        amostra?.pause();
        const a = new Audio(url); play._audio = a; amostra = a;
        a.onended = () => { URL.revokeObjectURL(url); play.textContent = '▶'; play._audio = null; };
        await a.play(); play.textContent = '⏸';
      } catch { avisar('A voz não respondeu, tenta de novo.'); play.textContent = '▶'; }
    };
    const info = el('div'); info.style.flex = '1';
    info.append(el('strong', '', nome), el('div', '', origem));
    const escolher = el('button', '', Narracao.vozAtual() === id ? '✅ Escolhida' : 'Escolher');
    escolher.style.cssText = 'padding:10px 14px;border-radius:12px;border:0;background:#7b2ff7;color:#fff;font-size:15px;flex:none';
    escolher.onclick = () => { Narracao.definirVoz(id);
      avisar('Voz escolhida: ' + nome + ' — ' + origem);
      amostra?.pause(); fundo.remove(); abrirConfig(); };
    linha.append(play, info, escolher);
    caixa.append(linha);
  });
  caixa.append(el('p', '', '🗣️ Vozes dos personagens (gibi e mangá):'));
  const grupos = el('div'); grupos.style.cssText = 'display:flex;gap:10px';
  [['br', 'Brasil'], ['pt', 'Portugal']].forEach(([id, nome]) => {
    const atual = localStorage.getItem('dm-vozes') === 'pt' ? 'pt' : 'br';
    const op = botaoLeitor((atual === id ? '✅ ' : '') + nome, () => {
      localStorage.setItem('dm-vozes', id); amostra?.pause(); fundo.remove(); abrirConfig(); });
    op.style.flex = '1'; grupos.append(op);
  });
  caixa.append(grupos);
  const sair = el('button', '', '🚪');
  sair.title = 'Sair da conta';
  sair.style.cssText = 'position:absolute;top:14px;right:14px;width:42px;height:42px;border-radius:50%;background:#c2183f;color:#fff;font-size:18px;border:0';
  sair.onclick = async () => { await fetch('/api/sair', { method: 'POST' }); location.href = '/'; };
  caixa.style.position = 'relative'; caixa.append(sair);
  const voltar = el('button', '', '⬅ Voltar para a biblioteca');
  voltar.style.cssText = 'width:100%;margin-top:10px;padding:14px;border-radius:12px;font-size:16px;border:0;background:#f5b301;color:#111';
  voltar.onclick = () => { amostra?.pause(); fundo.remove(); };
  caixa.append(voltar); fundo.append(caixa); document.body.append(fundo);
}
$('todos').onclick = () => {
  categoria = ''; $('busca').value = '';
  [...$('cats').children].forEach(x => x.classList.remove('on'));
  mostrar();
};
$('busca').oninput = mostrar;
$('mic').onclick = aoMicrofone;
mostrar();
fetch(API).then(r => {
  if (r.status === 401) location.href = '/';
  return r.ok ? r.json() : Promise.reject();
}).then(d => { conteudos = d; mostrar(); })
  .catch(() => avisar('Não foi possível carregar os conteúdos.'));

// Administrador logado: atalho para o painel, sem digitar /admin
fetch('/api/eu').then(r => r.json()).then(d => {
  if (!d.admin) return;
  const a = document.createElement('a');
  a.href = '/admin'; a.textContent = '⚙ Administrador';
  a.style.cssText = 'position:fixed;top:10px;right:10px;z-index:99;background:linear-gradient(135deg,#7b2ff7,#00c2ff);color:#fff;font-weight:700;padding:10px 14px;border-radius:999px;text-decoration:none;box-shadow:0 4px 16px rgba(0,0,0,.45);font-size:14px';
  document.body.appendChild(a);
}).catch(() => {});

// ===== visual dos cards pequenos e da ficha =====
document.querySelector('.narra')?.remove(); // o idioma fica só nas Configurações
const estilo = document.createElement('style');
estilo.textContent = `
#lista{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;padding:8px}
article.mini{display:block;margin:0;padding:4px;cursor:pointer}
.mini .capa{position:relative;width:100%;min-height:0;aspect-ratio:2/3}
.mini h3{font-size:.72rem;margin-top:4px;text-align:center;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
article.topo-novo{width:46%;margin:8px auto;border-color:#a44cff;box-shadow:0 0 14px #a44cff}
.selo{position:absolute;top:4px;left:4px;background:#ff2d55;color:#fff;font:800 .65rem system-ui;padding:3px 7px;border-radius:8px}
.vazio{grid-column:1/-1;text-align:center;padding:16px}
.ficha{position:fixed;inset:0;z-index:150;background:#060a2a;overflow:auto;padding:18px;text-align:center}
.ficha .capa{width:58%;max-width:260px;aspect-ratio:2/3;margin:0 auto 12px}
.ficha h2{display:block;border:0;font-size:1.3rem}
.ficha small{color:#7fd4ff}
.ficha p{margin:12px 0;line-height:1.5;text-align:left}
.fichaAcoes{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fichaAcoes button:last-child{grid-column:1/-1}
#aviso{z-index:300}`;
document.head.append(estilo);
