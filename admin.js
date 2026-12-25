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
let importando = false;
async function importar(link, texto) {
  if (importando) return avisar('Espere o robô terminar.');
  importando = true; $('puxarLote').disabled = true;
  const andamento = t => { $('andamento').textContent = t; avisar(t); };
  andamento('🤖 Abrindo o link...');
  try {
    const lote = await api('/api/admin/robo/lote', 'POST', { link, texto });
    const atuais = lote && await api(CONTEUDOS);
    if (!atuais) return andamento('Não consegui abrir o link.');
    const obras = lote.obras.sort((a, b) => (b.capitulos?.length || 0) - (a.capitulos?.length || 0));
    let novos = 0, completados = 0, repetidos = 0, falhas = 0, herdada = '';
    for (const [n, o] of obras.entries()) {
      $('andamento').textContent = `🤖 ${n + 1} de ${obras.length}: ${o.nome}`;
      const ja = atuais.find(c => c.link === o.link);
      const temNovos = ja && o.capitulos && o.capitulos.length !== ja.capitulos?.length;
      if (ja && !temNovos && (ja.status === 'Publicado' || (ja.capa && ja.descricao && ja.ano && ja.categoria))) { herdada ||= ja.categoria; repetidos++; continue; }
      const r = (await api('/api/admin/robo/analisar', 'POST', { texto: o.analisar || o.link, contexto: lote.contexto, lote: true,
        limpo: o.capitulos ? { ...o.ia, tituloLimpo: o.ia?.tituloLimpo || o.nome } : o.ia }))?.itens?.[0];
      const p = r?.preencher || {}, motivos = [...(r?.robo?.motivos || ['o robô não conseguiu ler esta obra'])];
      // A sinopse da sua mensagem vai para a obra principal
      const m = n === 0 && (o.capitulos || obras.length === 1) ? lote.msg : {};
      let categoria = trava.value || p.categoria || o.ia?.categoriaProvavel || '';
      if (!categoria && herdada) { categoria = herdada; motivos.push('categoria copiada da coleção: confira'); }
      if (!categoria) motivos.push('escolha a categoria');
      herdada ||= categoria;
      const achado = { titulo: o.capitulos ? o.ia?.tituloLimpo || o.nome : m.titulo && obras.length === 1 ? m.titulo : p.titulo || o.nome,
        descricao: m.descricao || p.descricao || '', ano: m.ano || p.ano, autor: m.autor || p.autor || '' };
      const robo = { ...r?.robo, motivos };
      const salvo = ja
        ? await api(`${CONTEUDOS}/${ja.id}`, 'PUT', { ...ja, descricao: ja.descricao || achado.descricao, ano: ja.ano || achado.ano, categoria: ja.categoria || categoria,
            capa: ja.capa || p.capa || '', capaUrl: ja.capa ? ja.capaUrl : p.capaUrl, capitulos: o.capitulos || ja.capitulos, robo })
        : await api(CONTEUDOS, 'POST', { ...p, ...achado, categoria, link: o.link, capitulos: o.capitulos, textoColado: n === 0 ? texto : '',
            idioma: p.idioma || 'Português', robo, status: 'Aguardando confirmação' });
      if (!salvo) falhas++; else { ja ? completados++ : novos++; mostrar(); }
    }
    andamento(`Pronto: ${novos} novas em Aguardando, ${completados} revisadas, ${repetidos} repetidas, ${falhas} com falha.`);
  } finally { importando = false; $('puxarLote').disabled = false; }
}
$('puxarLote').onclick = () => {
  const link = $('lote').value.trim();
  if (!link) return avisar('Cole o link da pasta.');
  importar(link, '');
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
    if (importando) { ultimoLink = ''; return avisar('Espere o robô terminar.'); }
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
