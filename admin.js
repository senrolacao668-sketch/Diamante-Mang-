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
let capa = '', capaUrl = '', autor = '', roboInfo = null, editando = null, tempo;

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
    capa, capaUrl, textoColado, ano: $('ano').value, autor, robo: roboInfo, categoria: $('categoria').value, idioma: $('idioma').value, status };
  if (!await api(editando ? `${CONTEUDOS}/${editando}` : CONTEUDOS, editando ? 'PUT' : 'POST', item)) return;
  ['link','titulo','descricao','capa','ano','categoria'].forEach(i => $(i).value = '');
  capa = ''; capaUrl = ''; autor = ''; roboInfo = null; editando = null; ultimoLink = ''; doRobo = {}; mostrarCapa(); mostrar();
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
  editando = c.id; capa = c.capa; capaUrl = ''; autor = c.autor || ''; roboInfo = c.robo || null;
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
  d.append(capaDe(c), el('b', '', c.titulo), botoesDe(c));
  d.onclick = () => abrirFicha(c);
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
// Lote: uma obra por vez; a falha de uma não para as outras
$('puxarLote').onclick = async () => {
  const link = $('lote').value.trim(), botao = $('puxarLote');
  if (!link) return avisar('Cole o link da pasta.');
  botao.disabled = true; $('andamento').textContent = 'Abrindo a pasta...';
  const lote = await api('/api/admin/robo/lote', 'POST', { link });
  const atuais = lote && await api(CONTEUDOS);
  if (!atuais) { botao.disabled = false; return $('andamento').textContent = 'Não consegui abrir o lote.'; }
  let completados = 0, novos = 0, repetidos = 0, falhas = 0;
  for (const [n, o] of lote.obras.entries()) {
    $('andamento').textContent = `🤖 ${n + 1} de ${lote.obras.length}: ${o.nome}`;
    const ja = atuais.find(c => c.link === o.link);
    if (ja && (ja.status === 'Publicado' || (ja.capa && ja.descricao && ja.ano && ja.categoria))) { repetidos++; continue; }
    const r = (await api('/api/admin/robo/analisar', 'POST', { texto: o.link, contexto: lote.contexto, limpo: o.ia, lote: true }))?.itens?.[0];
    const p = r?.preencher || {};
    if (ja) {
      const sujo = ja.titulo === o.nome || /^\W/.test(ja.titulo);
      const novo = { ...ja, titulo: sujo && p.titulo ? p.titulo : ja.titulo, categoria: ja.categoria || p.categoria || '', descricao: ja.descricao || p.descricao || '', ano: ja.ano || p.ano, robo: r?.robo || ja.robo,
        capa: ja.capa || p.capa || '', capaUrl: ja.capa ? ja.capaUrl : p.capaUrl };
      (await api(`${CONTEUDOS}/${ja.id}`, 'PUT', novo)) ? completados++ : falhas++;
      mostrar(); continue;
    }
    const salvo = await api(CONTEUDOS, 'POST', { ...p, link: o.link, titulo: p.titulo || o.nome, idioma: p.idioma || 'Português',
      robo: r?.robo || { motivos: ['o robô não conseguiu ler esta obra'] }, status: 'Aguardando confirmação' });
    salvo ? novos++ : falhas++;
    if (salvo) mostrar();
  }
  $('andamento').textContent = `Pronto: ${novos} novas, ${completados} revisadas, ${repetidos} repetidas, ${falhas} com falha.`;
  botao.disabled = false;
};
async function mostrar() {
  const [conteudos, pedidos] = await Promise.all([api(CONTEUDOS), api('/api/pedidos')]);
  if (!conteudos || !pedidos) return;
  $('pedidos').replaceChildren();
  if (!pedidos.length) $('pedidos').append(el('p', 'item', 'Nenhum pedido de acesso no momento.'));
  const novos = conteudos.filter(c => c.status !== 'Publicado'), prontos = conteudos.filter(c => c.status === 'Publicado');
  $('total').textContent = prontos.length;
  $('novos').replaceChildren(...(novos.length ? novos.map(cartao) : [el('p', '', 'Nada aguardando.')]));
  $('lista').replaceChildren(...prontos.map(cartao));
  // Cada pedido: {email, status}. O cadastro (servidor) é que vai criar esses pedidos.
  pedidos.forEach(p => {
    const decidir = status => async () => { await api('/api/pedidos/' + encodeURIComponent(p.email), 'PATCH', { status }); mostrar(); };
    linha($('pedidos'), [el('b', '', p.email), el('p', '', p.status || 'Aguardando')],
      [['Liberar', 'sim', decidir('Liberado')], ['Rejeitar', 'nao', decidir('Rejeitado')]]);
  });
}
$('publicar').onclick = () => guardar('Publicado');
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
