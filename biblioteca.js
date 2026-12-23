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

// ===== narração (pacote da Turquesa: Edge TTS, sem chave) =====
const Narracao = (() => {
  let pedacos = [], indice = 0, tocando = false, audio = null, urlAtual = null;
  let voz = localStorage.getItem('vozNarracao') || 'pt-BR-FranciscaNeural';
  function fatiar(texto) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
    const frases = limpo.match(/[^.!?…]+[.!?…]+["”']?\s*|[^.!?…]+$/g) || [];
    const partes = []; let atual = '';
    for (const f of frases) {
      if ((atual + f).length > 900 && atual) { partes.push(atual.trim()); atual = ''; }
      atual += f;
    }
    if (atual.trim()) partes.push(atual.trim());
    return partes;
  }
  async function buscarAudio(texto) {
    const r = await fetch('/api/narracao', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto, voz }) });
    if (!r.ok) throw new Error('narracao ' + r.status);
    return URL.createObjectURL(await r.blob());
  }
  async function tocarPedaco() {
    if (!tocando || indice >= pedacos.length) { tocando = false; return; }
    try {
      urlAtual = await buscarAudio(pedacos[indice]);
      audio = new Audio(urlAtual);
      audio.onended = () => { URL.revokeObjectURL(urlAtual); indice++; tocarPedaco(); };
      audio.onerror = () => { tocando = false; };
      await audio.play();
    } catch { tocando = false; avisar('A voz não respondeu, tenta de novo.'); }
  }
  return {
    definirVoz(v) { voz = v; localStorage.setItem('vozNarracao', v); },
    vozAtual() { return voz; },
    ouvir(texto) { pedacos = fatiar(texto); indice = 0; tocando = true; tocarPedaco(); },
    pausar() { tocando = false; if (audio) audio.pause(); },
    continuar() { tocando = true;
      if (audio && audio.paused && indice < pedacos.length) audio.play(); else tocarPedaco(); },
    parar() { tocando = false; indice = 0; if (audio) { audio.pause(); audio = null; } },
  };
})();
async function textoDoEpub(item) {
  const r = await fetch('/api/leitor/' + item.id);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.tipo !== 'epub') return null;
  await script('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
  const resp = await fetch('/api/epub/' + item.id);
  if (!resp.ok) throw new Error('epub');
  const zip = await JSZip.loadAsync(await resp.arrayBuffer());
  const nomes = Object.keys(zip.files).filter(n => /\.(x?html?)$/i.test(n)).sort();
  let texto = '';
  for (const n of nomes.slice(0, 30)) {
    const html = await zip.files[n].async('string');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    texto += ' ' + (doc.body ? doc.body.textContent : '');
    if (texto.length > 60000) break;
  }
  return texto.replace(/\s+/g, ' ').trim();
}
let ouvindoItem = null;
async function aoOuvir(item) {
  if (ouvindoItem === item.id) { Narracao.pausar(); ouvindoItem = null;
    return avisar('Narração pausada. Aperta Ouvir com IA de novo para continuar do começo.'); }
  avisar('Preparando a narração...');
  let texto = null;
  try { texto = await textoDoEpub(item); } catch {}
  if (!texto) return avisar('Por enquanto a narração é nos livros EPUB. PDF chega na próxima frente.');
  ouvindoItem = item.id;
  avisar('🎧 Narrando: ' + item.titulo);
  Narracao.ouvir(texto);
}

function aoMicrofone() { avisar('A pesquisa por voz ainda não está ligada.'); }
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
function cartao(item, grande) {
  const a = el('article', grande ? 'grande' : '');
  const capa = el('div', 'capa', item && item.capa ? '' : 'Capa');
  if (item && item.capa) capa.style.backgroundImage = `url("${item.capa.startsWith('data:') ? item.capa : encodeURI(item.capa)}")`;
  const info = el('div', 'info');
  info.append(el('h3', '', item ? item.titulo : 'Em breve'),
    el('p', '', item ? item.descricao : 'Novo conteúdo vai aparecer aqui.'),
    el('small', '', item ? `${item.idioma} | ${item.categoria}` : ''));
  const acoes = el('div', 'acoes');
  const botao = (classe, texto, acao) => {
    const b = el('button', classe, texto);
    b.onclick = () => item ? acao(item) : avisar('Ainda não há conteúdo nesta vaga.');
    acoes.append(b);
  };
  botao('ler', '▶ Ler Agora', aoLer);
  botao('ouvir', '🎧 Ouvir com IA', aoOuvir);
  botao('fav', item && favoritos.includes(item.id) ? '★' : '☆', i => {
    favoritos = favoritos.includes(i.id) ? favoritos.filter(x => x !== i.id) : [...favoritos, i.id];
    try { localStorage.setItem('dm-fav', JSON.stringify(favoritos)); } catch {}
    mostrar();
  });
  if (aba === 'biblioteca' && item) {
    const tirar = el('button', 'fav', '🗑️ Tirar');
    tirar.onclick = () => {
      favoritos = favoritos.filter(x => x !== item.id);
      try { localStorage.setItem('dm-fav', JSON.stringify(favoritos));
        const pr = JSON.parse(localStorage.getItem('dm-progresso')) || {};
        delete pr[item.id]; localStorage.setItem('dm-progresso', JSON.stringify(pr)); } catch {}
      avisar('Tirado da sua biblioteca.'); mostrar();
    };
    acoes.append(tirar);
  }
  a.append(capa, info, acoes);
  return a;
}
function mostrar() {
  const busca = $('busca').value.trim().toLowerCase();
  const filtrados = conteudos.filter(c =>
    (!categoria || c.categoria === categoria) &&
    (aba !== 'favoritos' || favoritos.includes(c.id)) &&
    (aba !== 'biblioteca' || favoritos.includes(c.id) ||
      (JSON.parse(localStorage.getItem('dm-progresso') || '{}')[c.id])) &&
    c.titulo.toLowerCase().includes(busca));
  const principal = aba === 'inicio' && !busca ? (filtrados.find(c => c.destaque) || filtrados[0]) : null;
  const resto = filtrados.filter(c => c !== principal);
  $('destaque').replaceChildren(...(aba === 'inicio' && !busca ? [cartao(principal, true)] : []));
  $('lista').replaceChildren(...(conteudos.length ? resto.map(c => cartao(c)) : [1,2,3].map(() => cartao(null))));
  if (conteudos.length && !filtrados.length) $('lista').append(el('article', '', 'Nada encontrado aqui ainda.'));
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
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  $('titulo').firstChild.textContent = aba === 'favoritos' ? '⭐ Favoritos'
    : aba === 'biblioteca' ? '📚 Minha Biblioteca' : '⭐ Mais Populares';
  mostrar();
});
function abrirConfig() {
  const fundo = el('div'); fundo.style.cssText = 'position:fixed;inset:0;background:rgba(2,6,30,.94);z-index:60;overflow:auto;padding:18px';
  const caixa = el('div'); caixa.style.cssText = 'background:#0a1440;border:2px solid #2b6cff;border-radius:18px;padding:20px;width:100%;max-width:440px;margin:auto;color:#fff';
  caixa.append(el('h2', '', '⚙️ Configurações'));
  caixa.append(el('p', '', 'Idioma da narração e tradução:'));
  const sel = el('select');
  ['Português','Inglês','Espanhol','Japonês'].forEach(i => { const o = el('option', '', i); o.value = i; sel.append(o); });
  sel.value = localStorage.getItem('dm-idioma') || 'Português';
  sel.style.cssText = 'width:100%;padding:12px;border-radius:12px;font-size:16px;color:#111;background:#fff';
  sel.onchange = () => { localStorage.setItem('dm-idioma', sel.value); avisar('Idioma salvo: ' + sel.value); };
  caixa.append(sel);
  caixa.append(el('p', '', '🎙️ Voz do narrador — aperta o play para ouvir e escolhe a sua:'));
  const vozes = [
    ['pt-BR-FranciscaNeural', 'Francisca', 'Português do Brasil (BR)'],
    ['pt-BR-AntonioNeural', 'Antonio', 'Português do Brasil (BR)'],
    ['pt-PT-RaquelNeural', 'Raquel', 'Português de Portugal (PT)'],
    ['pt-PT-DuarteNeural', 'Duarte', 'Português de Portugal (PT)'],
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
        const url = URL.createObjectURL(await r.blob());
        const a = new Audio(url); play._audio = a;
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
      fundo.remove(); abrirConfig(); };
    linha.append(play, info, escolher);
    caixa.append(linha);
  });
  const sair = el('button', '', '🚪');
  sair.title = 'Sair da conta';
  sair.style.cssText = 'position:absolute;top:14px;right:14px;width:42px;height:42px;border-radius:50%;background:#c2183f;color:#fff;font-size:18px;border:0';
  sair.onclick = async () => { await fetch('/api/sair', { method: 'POST' }); location.href = '/'; };
  caixa.style.position = 'relative'; caixa.append(sair);
  const voltar = el('button', '', '⬅ Voltar para a biblioteca');
  voltar.style.cssText = 'width:100%;margin-top:10px;padding:14px;border-radius:12px;font-size:16px;border:0;background:#f5b301;color:#111';
  voltar.onclick = () => fundo.remove();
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
