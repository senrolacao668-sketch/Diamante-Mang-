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
let leitorEl = null;
function fecharLeitor() {
  if (leitorEl) { leitorEl.remove(); leitorEl = null; }
  document.body.style.overflow = '';
}
function abrirLeitor(titulo, idArquivo) {
  fecharLeitor();
  leitorEl = el('div', 'leitor');
  leitorEl.style.cssText = 'position:fixed;inset:0;z-index:200;background:#0b1026;display:flex;flex-direction:column;height:100dvh';
  const barra = el('div');
  barra.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;background:#141b3d';
  const voltar = el('button', '', '⬅ Voltar');
  voltar.style.cssText = 'background:linear-gradient(135deg,#7b2ff7,#00c2ff);color:#fff;font-weight:700;border:0;padding:10px 14px;border-radius:999px;font-size:14px';
  voltar.onclick = fecharLeitor;
  const nome = el('b', '', titulo || 'Lendo');
  nome.style.cssText = 'flex:1;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center';
  const cheia = el('button', '', '⛶ Tela Cheia');
  cheia.style.cssText = voltar.style.cssText;
  cheia.onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (leitorEl.requestFullscreen) leitorEl.requestFullscreen();
  };
  barra.append(voltar, nome, cheia);
  const quadro = document.createElement('iframe');
  quadro.src = 'https://drive.google.com/file/d/' + idArquivo + '/preview';
  quadro.title = titulo || 'Leitor';
  quadro.allow = 'autoplay; fullscreen';
  quadro.setAttribute('allowfullscreen', '');
  quadro.style.cssText = 'flex:1;width:100%;border:0;background:#fff';
  leitorEl.append(barra, quadro);
  document.body.append(leitorEl);
  document.body.style.overflow = 'hidden';
}
function aoLer(item) {
  const drive = analisarDrive(item.link);
  if (drive && drive.tipo === 'arquivo') return abrirLeitor(item.titulo, drive.id);
  if (drive && drive.tipo === 'pasta') return avisar('Pasta: capítulos chegam no próximo passo.');
  if (/^https?:\/\//i.test(item.link)) window.open(item.link, '_blank', 'noopener');
  else avisar('Este conteúdo está sem link.');
}
// ===== fim do leitor =====
function aoOuvir(item) { avisar('A narração com IA ainda não está ligada.'); }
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
  a.append(capa, info, acoes);
  return a;
}
function mostrar() {
  const busca = $('busca').value.trim().toLowerCase();
  const filtrados = conteudos.filter(c =>
    (!categoria || c.categoria === categoria) &&
    (aba !== 'favoritos' || favoritos.includes(c.id)) &&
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
  if (b.dataset.aba === 'biblioteca' || b.dataset.aba === 'config') return avisar('Essa área ainda vai ser criada.');
  aba = b.dataset.aba;
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  $('titulo').firstChild.textContent = aba === 'favoritos' ? '⭐ Favoritos' : '⭐ Mais Populares';
  mostrar();
});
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
