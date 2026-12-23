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
  if (status === 'Publicado' && !titulo) return avisar('Escreva o título antes de publicar.');
  const item = { link, titulo, descricao: $('descricao').value.trim(),
    capa, capaUrl, textoColado, ano: $('ano').value, autor, robo: roboInfo, categoria: $('categoria').value, idioma: $('idioma').value, status };
  if (!await api(editando ? `${CONTEUDOS}/${editando}` : CONTEUDOS, editando ? 'PUT' : 'POST', item)) return;
  ['link','titulo','descricao','capa','ano'].forEach(i => $(i).value = '');
  capa = ''; capaUrl = ''; autor = ''; roboInfo = null; editando = null; mostrarCapa(); mostrar();
  avisar(status === 'Publicado' ? 'Publicado na aba do usuário.' : 'Enviado. Falta você confirmar na lista.');
}
function linha(caixa, filhos, botoes) {
  const d = el('div', 'item'), b = el('div', 'botoes');
  botoes.forEach(([texto, classe, acao]) => { const x = el('button', classe, texto); x.onclick = acao; b.append(x); });
  d.append(...filhos, b);
  caixa.append(d);
}
async function mostrar() {
  const [conteudos, pedidos] = await Promise.all([api(CONTEUDOS), api('/api/pedidos')]);
  if (!conteudos || !pedidos) return;
  $('lista').replaceChildren();
  $('pedidos').replaceChildren();
  if (!conteudos.length) $('lista').append(el('p', 'item', 'Nenhum conteúdo adicionado.'));
  if (!pedidos.length) $('pedidos').append(el('p', 'item', 'Nenhum pedido de acesso no momento.'));
  conteudos.forEach(c => {
    const img = el('img'); img.src = c.capa || 'img/diamante.jpg'; img.alt = '';
    const botoes = [
      ['Editar', '', () => {
        editando = c.id; capa = c.capa; capaUrl = ''; autor = c.autor || ''; roboInfo = c.robo || null;
        $('ano').value = c.ano || '';
        ['link','titulo','descricao','categoria','idioma'].forEach(i => $(i).value = c[i]);
        mostrarCapa(); scrollTo(0, 0);
      }],
      ['Excluir', 'nao', async () => { if (confirm('Apagar este conteúdo?')) { await api(`${CONTEUDOS}/${c.id}`, 'DELETE'); mostrar(); } }]];
    if (c.status !== 'Publicado') botoes.unshift(['Confirmar', 'sim', async () => {
      await api(`${CONTEUDOS}/${c.id}`, 'PUT', { ...c, status: 'Publicado' }); mostrar();
    }]);
    linha($('lista'), [img, el('b', '', c.titulo), el('p', '', c.descricao), el('p', '', `${c.idioma} | ${c.categoria} | ${c.status}`)], botoes);
  });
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
async function roboAoColar() {
  const texto = $('link').value.trim();
  if (!/https?:\/\//.test(texto)) return;
  avisar('🤖 Robô lendo o link...');
  const r = await api('/api/admin/robo/analisar', 'POST', { texto,
    atual: { titulo: $('titulo').value, descricao: $('descricao').value, temCapa: !!capa } });
  const item = r?.itens?.[0]; if (!item) return;
  const p = item.preencher || {};
  if (p.titulo && !$('titulo').value) $('titulo').value = p.titulo;
  if (p.descricao && !$('descricao').value) $('descricao').value = p.descricao;
  if (p.categoria) $('categoria').value = p.categoria;
  if (p.idioma) $('idioma').value = p.idioma;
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
