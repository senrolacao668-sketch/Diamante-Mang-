const $ = id => document.getElementById(id);
async function api(rota, metodo = 'GET', dados) {
  try {
    const r = await fetch(rota, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: dados && JSON.stringify(dados) });
    if (r.status === 401) return location.reload();
    const d = await r.json();
    if (r.ok) return d;
    avisar(d.erro);
  } catch { avisar('Não consegui falar com o servidor.'); }
}
const CONTEUDOS = '/api/admin/conteudos';
let capa = '', capaUrl = '', autor = '', roboInfo = null, editando = null, statusEditando = '', tempo;

function avisar(t) {
  $('aviso').textContent = t;
  clearTimeout(tempo);
  tempo = setTimeout(() => $('aviso').textContent = '', 2800);
}
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto) e.textContent = texto;
  return e;
}
function mostrarCapa() {
  const img = capa || capaUrl;
  $('previa').style.backgroundImage = img ? `url("${img}")` : '';
  $('previa').firstChild.textContent = img ? '' : '🖼️ Toque para selecionar uma capa';
}
async function guardar(status) {
  const textoColado = $('link').value.trim();
  const link = (textoColado.match(/https?:\/\/[^\s<>"']+/) || [''])[0].replace(/[),.;]+$/, ''), titulo = $('titulo').value.trim();
  if (!/^https?:\/\/\S+$/i.test(link)) return avisar('Cole um link que comece com http.');
  if (status === 'Publicado' && !$('categoria').value) return avisar('Escolha a categoria antes de publicar.');
  if (status === 'Publicado' && !titulo) return avisar('Escreva o título antes de publicar.');
  const item = { link, titulo, descricao: $('descricao').value.trim(),
    capa, capaUrl, textoColado, categoria: $('categoria').value || (editando ? '' : localStorage.getItem('dm-trava') || ''), ano: $('ano').value, autor, robo: roboInfo, idioma: $('idioma').value, status };
  if (!await api(editando ? `${CONTEUDOS}/${editando}` : CONTEUDOS, editando ? 'PUT' : 'POST', item)) return;
  ['link','titulo','descricao','capa','ano','categoria'].forEach(i => $(i).value = '');
  capa = ''; capaUrl = ''; autor = ''; roboInfo = null; editando = null; statusEditando = ''; ultimoLink = ''; doRobo = {}; mostrarCapa(); mostrar();
  avisar(status === 'Publicado' ? 'Publicado na aba do usuário.' : 'Enviado. Falta você confirmar na lista.');
}
function linha(caixa, filhos, botoes) {
  const d = el('div', 'item'), b = el('div', 'botoes');
  botoes.forEach(([texto, classe, acao]) => { const x = el('button', classe, texto); x.onclick = acao; b.append(x); });
  d.append(...filhos, b);
  caixa.append(d);
}
function capaDe(c) { const i = el('img'); i.src = c.capa || 'img/diamante.jpg'; i.alt = ''; i.loading = 'lazy'; return i; }
function editar(c) {
  statusEditando = c.status; editando = c.id; capa = c.capa; capaUrl = ''; autor = c.autor || ''; roboInfo = c.robo || null;
  $('ano').value = c.ano || '';
  ['link','titulo','descricao','categoria','idioma'].forEach(i => $(i).value = c[i]);
  mostrarCapa(); scrollTo(0, 0);
}
function botoesDe(c, fechar = () => {}) {
  const b = el('div', 'botoes');
  const novo = (texto, classe, acao) => { const x = el('button', classe, texto); x.onclick = e => { e.stopPropagation(); acao(); }; b.append(x); };
  novo('Editar', '', () => { fechar(); editar(c); });
  novo('Excluir', 'nao', async () => { if (confirm('Apagar este conteúdo?')) { await api(`${CONTEUDOS}/${c.id}`, 'DELETE'); fechar(); mostrar(); } });
  if (c.status !== 'Publicado') novo('Enviar', 'sim', async () => {
    if (!c.categoria) { fechar(); editar(c); return avisar('Escolha a categoria e envie.'); }
    await api(`${CONTEUDOS}/${c.id}`, 'PUT', { ...c, status: 'Publicado' }); fechar(); mostrar();
  });
  return b;
}
function cartao(c) {
  const d = el('div', 'item');
  d.append(capaDe(c), el('b', '', c.titulo), el('small', '', [c.categoria || '⚠️ sem categoria', c.capitulos && c.capitulos.length + ' capítulos'].filter(Boolean).join(' • ')), botoesDe(c));
  d.onclick = () => abrirFicha(c);
  if (marcados && c.status !== 'Publicado') {
    const caixa = el('b', '', marcados.has(c.id) ? '✅ Selecionado' : '⬜ Tocar para selecionar');
    caixa.style.cssText = 'display:block;padding:10px 0';
    d.querySelector('.botoes').replaceWith(caixa);
    if (marcados.has(c.id)) d.style.outline = '3px solid #2ecc71';
    d.onclick = () => { marcados.has(c.id) ? marcados.delete(c.id) : marcados.add(c.id); desenhar(); };
  }
  return d;
}
function abrirFicha(c) {
  const f = el('div', 'ficha'), fechar = () => f.remove(), acoes = el('div', 'botoes');
  [['▶ Ler', 'aoLer'], ['🎧 Ouvir', 'aoOuvir']].forEach(([texto, funcao]) => {
    const x = el('button', '', texto); x.onclick = () => conferir(c, funcao); acoes.append(x);
  });
  const volta = el('button', '', '⬅ Voltar'); volta.onclick = fechar;
  const avisos = (c.robo?.motivos || []).join(' • ');
  f.append(capaDe(c), el('h2', '', c.titulo), el('small', '', [c.ano, c.idioma, c.categoria || 'sem categoria'].filter(Boolean).join(' | ')),
    el('p', '', c.descricao || 'Sem descrição.'), el('p', 'motivo', avisos && '🤖 ' + avisos), acoes, botoesDe(c, fechar), volta);
  document.body.append(f);
}
// Ler e Ouvir usam o próprio leitor da biblioteca, sem mudar nada nele
function conferir(c, funcao) {
  const caixa = el('div', 'conferir'), quadro = el('iframe'), sair = el('button', '', '✖ Fechar conferência');
  quadro.allow = 'autoplay; fullscreen';
  quadro.onload = () => quadro.contentWindow[funcao]?.(c);
  quadro.src = '/biblioteca.html';
  sair.onclick = () => caixa.remove();
  caixa.append(quadro, sair); document.body.append(caixa);
}
// Categoria travada: vale para tudo que entrar até voltar ao Automático
const trava = el('select');
trava.add(new Option('🤖 Categoria automática', ''));
[...$('categoria').options].filter(o => o.value).forEach(o => trava.add(new Option('🔒 ' + o.text, o.value)));
trava.value = localStorage.getItem('dm-trava') || '';
trava.onchange = () => localStorage.setItem('dm-trava', trava.value);
$('lote').before(trava);
// Os dois campos usam o mesmo caminho: divide por obra e tudo cai em Aguardando
// O lote roda no servidor: aqui só começa e mostra o andamento
async function importar(link, texto) {
  const r = await api('/api/admin/lote/iniciar', 'POST', { link, texto, trava: trava.value });
  if (r) { viuLote = true; $('lote').value = ''; $('link').value = ''; avisar('🤖 Lote no servidor. Pode apagar a tela ou sair.'); painelLote(); }
}
const painel = el('div'); $('andamento').after(painel);
let relogio, antes = '', viuLote = false, sumir;
async function painelLote() {
  clearTimeout(relogio);
  const s = await api('/api/admin/lote');
  // Uma falha de conexão não pode congelar o painel: tenta de novo
  if (!s) { relogio = setTimeout(painelLote, 15000); return; }
  const ativo = s.estado !== 'parado' || s.abrindo;
  const fechar = () => { viuLote = false; $('andamento').textContent = ''; painel.replaceChildren(); };
  // Lote antigo não volta; o que acabou agora fica 90 segundos e fecha
  if (ativo) { viuLote = true; clearTimeout(sumir); sumir = null; }
  else if (!viuLote) return fechar();
  else sumir ||= setTimeout(() => { sumir = null; fechar(); }, 90000);
  $('andamento').textContent = s.abrindo ? '🤖 Abrindo o link...' : s.total || s.erro ?
    `Lote ${s.estado}: ${s.total} no total • ${s.entraram} entraram • ${s.completados} completados • ${s.repetidos} repetidos • ${s.faltam} faltam • ${s.erros} com erro` : '';
  painel.replaceChildren();
  const linha = t => t && painel.append(el('p', '', t));
  linha(s.erro);
  linha(s.atual && `Agora: ${s.atual} (há ${s.minutos} min)`);
  linha(Object.entries(s.tipos).map(([k, n]) => `${k}: ${n}`).join(' • '));
  s.porQue.forEach(linha);
  if (s.bancoMB !== null) linha(`Banco: ${s.bancoMB} MB${s.bancoMB > 400 ? ' ⚠️ perto do limite de 512 MB do plano grátis do Atlas' : ''}`);
  const botao = (t, acao) => { const b = el('button', '', t); b.type = 'button'; b.onclick = async () => { await api('/api/admin/lote/' + acao, 'POST', {}); painelLote(); }; painel.append(b); };
  if (s.estado === 'rodando') botao('⏸️ Pausar', 'pausar');
  if (s.estado === 'pausado') botao('▶️ Continuar', 'continuar');
  if (ativo) botao('✖ Cancelar', 'cancelar');
  const marca = `${s.entraram} ${s.completados}`;
  if (antes && antes !== marca) mostrar();
  antes = marca;
  if (ativo) relogio = setTimeout(painelLote, 8000);
}
painelLote();
$('puxarLote').onclick = () => {
  const link = $('lote').value.trim();
  if (!link) return avisar('Cole o link da pasta.');
  importar(link, '');
};
// Selecionar vários / Enviar tudo
let marcados = null, aguardando = [];
const massa = el('div', 'botoes'); massa.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px';
$('novos').before(massa);
function barraMassa() {
  massa.replaceChildren();
  if (marcados) for (const id of [...marcados]) if (!aguardando.includes(id)) marcados.delete(id);
  const botao = (t, classe, acao) => { const b = el('button', classe, t); b.type = 'button'; b.style.flex = '1 1 45%'; b.onclick = acao; massa.append(b); };
  const agir = async (tipo, ids, pergunta) => {
    if (!ids.length) return avisar('Nenhum card selecionado.');
    if (!confirm(pergunta)) return;
    avisar('Trabalhando...');
    const r = await api('/api/admin/massa/' + tipo, 'POST', { ids });
    if (r) { $('massa-aviso').textContent = r.aviso; marcados = null; }
    mostrar();
  };
  if (!marcados) {
    if (!aguardando.length) return;
    botao('☑️ Selecionar vários', '', () => { marcados = new Set(); desenhar(); });
    botao(`✈️ Enviar 50 (novos: ${nProntos})`, 'sim', async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Enviando 50...';
      const r = await api('/api/admin/enviar50', 'POST', {});
      if (r) { $('massa-aviso').textContent = r.aviso; avisar(r.aviso); }
      await mostrar(); b.disabled = false;
    });
  } else {
    const n = marcados.size;
    botao(`✈️ Enviar selecionados (${n})`, 'sim', () => agir('enviar', [...marcados], `Enviar ${n} cards para a biblioteca?`));
    botao(`🗑️ Excluir selecionados (${n})`, 'nao', () => agir('excluir', [...marcados], `Mandar ${n} cards para a lixeira?`));
    botao('Marcar todos', '', () => { marcados = new Set(aguardando); desenhar(); });
    botao('Cancelar seleção', '', () => { marcados = null; desenhar(); });
  }
}
const avisoMassa = el('p'); avisoMassa.id = 'massa-aviso'; massa.before(avisoMassa);
const abaUsuarios = el('a', '', '👥 Ver usuários e sugestões'); abaUsuarios.href = '/usuarios';
abaUsuarios.style.cssText = 'display:block;text-align:center;padding:14px;border:2px solid #2f7bff;border-radius:999px;color:#fff;text-decoration:none';
$('pedidos').append(abaUsuarios);
// Listagem única: 50 por vez, sem repetir, e só a atualização mais nova desenha
let novos = [], prontos = [], nProntos = 0, nPublicados = 0, pagNovos = 0, pagLista = 0, vez = 0, vezLista = 0;
const semRepetir = lista => [...new Map(lista.map(c => [c.id, c])).values()];
const mais = (texto, acao) => { const b = el('button', '', texto); b.type = 'button'; b.onclick = () => { b.disabled = true; acao(); }; return b; };
const busca = el('input'); busca.type = 'search'; busca.placeholder = 'Buscar título publicado...';
$('lista').before(busca);
function desenhar() {
  aguardando = novos.map(c => c.id);
  barraMassa();
  $('total').textContent = nPublicados;
  $('novos').replaceChildren(...(novos.length ? novos.map(cartao) : [el('p', '', 'Nenhum link novo aguardando.')]),
    ...(novos.length < nProntos ? [mais(`Mostrar mais (${novos.length} de ${nProntos})`, async () => {
      const d = await api(`/api/admin/quadro?pag=${++pagNovos}`); if (d) { novos = semRepetir([...novos, ...d.itens]); desenhar(); } })] : []));
  desenharLista();
}
function desenharLista(total) {
  $('lista').replaceChildren(...prontos.map(cartao), ...(prontos.length < (total ?? desenharLista.total) ? [mais(`Mostrar mais (${prontos.length} de ${total ?? desenharLista.total})`, () => publicados(true))] : []));
  if (total != null) desenharLista.total = total;
}
async function publicados(continuar) {
  const minha = ++vezLista; pagLista = continuar ? pagLista + 1 : 0;
  const d = await api(`/api/admin/publicados?pag=${pagLista}&q=${encodeURIComponent(busca.value.trim())}`);
  if (!d || minha !== vezLista) return;
  prontos = semRepetir(continuar ? [...prontos, ...d.itens] : d.itens);
  desenharLista.total = d.total; desenharLista(d.total);
}
async function mostrar() {
  const minha = ++vez; pagNovos = 0;
  const d = await api('/api/admin/quadro');
  if (minha !== vez) return;
  if (!d) return avisar('Não consegui carregar a lista. Seus conteúdos continuam salvos: atualize em um minuto.');
  novos = semRepetir(d.itens); nProntos = d.prontos; nPublicados = d.publicado;
  try { localStorage.setItem('dm-total', nPublicados); } catch {}
  desenhar();
  if ($('lista').closest('details')?.open ?? true) publicados();
}
$('lista').closest('details')?.addEventListener('toggle', e => { if (e.target.open) publicados(); });
let tempoBusca; busca.oninput = () => { clearTimeout(tempoBusca); tempoBusca = setTimeout(() => publicados(), 400); };
// Usuários e número aparecem na hora, sem esperar a lista
$('pedidos').replaceChildren(abaUsuarios);
try { $('total').textContent = localStorage.getItem('dm-total') || '…'; } catch {}
$('publicar').onclick = () => guardar(editando && statusEditando === 'Publicado' ? 'Publicado' : 'Aguardando confirmação');
$('publicar').lastElementChild && ($('publicar').lastElementChild.textContent = 'Vai para Aguardando confirmação');
$('atualizar').onclick = mostrar;
$('capa').onchange = e => {
  const arquivo = e.target.files[0];
  if (!arquivo) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 360; c.height = Math.round(360 * img.height / img.width);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    capa = c.toDataURL('image/jpeg', .8); mostrarCapa(); URL.revokeObjectURL(img.src);
  };
  img.src = URL.createObjectURL(arquivo);
};
// Robô automático: colou, ele analisa e preenche sozinho (sem botão)
let roboTimer;
let ultimoLink = '', doRobo = {};
async function roboAoColar() {
  const texto = $('link').value.trim();
  if (!/https?:\/\//.test(texto) || texto === ultimoLink) return;
  ultimoLink = texto;
  const drive = texto.match(/https?:\/\/drive\.google\.com\/[^\s<>"']+/);
  if (drive && !editando) {
    await importar(drive[0], texto);
    if ($('link').value.trim() === texto) { $('link').value = ''; ultimoLink = ''; }
    return;
  }
  // Link novo: limpa só o que o próprio robô tinha preenchido
  for (const [k, v] of Object.entries(doRobo)) if (k !== 'idioma' && $(k)?.value === String(v)) $(k).value = '';
  if (doRobo.capa && capa === doRobo.capa) capa = '';
  capaUrl = ''; doRobo = {}; mostrarCapa();
  avisar('🤖 Robô lendo o link...');
  const r = await api('/api/admin/robo/analisar', 'POST', { texto,
    atual: { titulo: $('titulo').value, descricao: $('descricao').value, categoria: $('categoria').value, temCapa: !!capa } });
  if (texto !== $('link').value.trim()) return;
  const item = r?.itens?.[0]; if (!item) return;
  const p = item.preencher || {};
  if (p.titulo && !$('titulo').value) $('titulo').value = p.titulo;
  if (p.descricao && !$('descricao').value) $('descricao').value = p.descricao;
  if (p.categoria) $('categoria').value = p.categoria;
  if (p.idioma) $('idioma').value = p.idioma;
  doRobo = p;
  if (p.capa && !capa) { capa = p.capa; mostrarCapa(); }
  if (p.capaUrl && !capa) { capaUrl = p.capaUrl; mostrarCapa(); }
  if (p.ano && !$('ano').value) $('ano').value = p.ano; autor = p.autor || autor; roboInfo = item.robo;
  avisar(item.robo?.prova ? '🤖 ' + item.robo.prova : '🤖 Não achei com certeza — sem travar, confira os campos.');
}
$('link').addEventListener('paste', () => { clearTimeout(roboTimer); roboTimer = setTimeout(roboAoColar, 400); });
$('link').addEventListener('input', () => { clearTimeout(roboTimer); roboTimer = setTimeout(roboAoColar, 1200); });
$('recolher').onclick = () => {
  const aberto = $('link').rows > 1;
  $('link').rows = aberto ? 1 : 4;
  $('recolher').textContent = aberto ? '🔻' : '🔺';
};
mostrar();

// Volta para a biblioteca sem digitar endereço
const voltar = document.createElement('a');
voltar.href = '/biblioteca.html'; voltar.textContent = '📚 Biblioteca';
voltar.style.cssText = 'position:fixed;top:10px;right:10px;z-index:99;background:linear-gradient(135deg,#7b2ff7,#00c2ff);color:#fff;font-weight:700;padding:10px 14px;border-radius:999px;text-decoration:none;box-shadow:0 4px 16px rgba(0,0,0,.45);font-size:14px';
document.body.appendChild(voltar);

// Entrada do robô 2
const saudeLink = el('a', '', '🩺 Saúde da biblioteca');
saudeLink.href = '/saude';
saudeLink.style.cssText = 'display:block;text-align:center;margin:12px;padding:14px;border:2px solid #2f7bff;border-radius:999px;background:#0d1650;color:#fff;font-weight:700;text-decoration:none';
$('link').parentElement.before(saudeLink);


;(()=>{const faixa=document.createElement('div');faixa.style.cssText='display:none;position:fixed;top:0;left:0;right:0;z-index:999;background:#ffd21f;color:#111;font:600 13px sans-serif;padding:8px 12px;text-align:center';document.body.append(faixa);
let visto='';try{visto=localStorage.getItem('aviso-visto')||''}catch{}let atual='';
faixa.onclick=()=>{visto=atual;try{localStorage.setItem('aviso-visto',visto)}catch{}faixa.style.display='none'};
const ver=async()=>{if(document.hidden)return;try{const r=await fetch('/api/supervisora/avisos');if(!r.ok)return;atual=(await r.json()).avisos.join(' • ');faixa.textContent=atual+'  ✖';faixa.style.display=atual&&atual!==visto?'block':'none'}catch{}};
ver();setInterval(ver,60000)})();
