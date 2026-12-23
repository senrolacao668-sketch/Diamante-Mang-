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
let capa = '', editando = null, tempo;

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
  $('previa').style.backgroundImage = capa ? `url("${capa}")` : '';
  $('previa').firstChild.textContent = capa ? '' : '🖼️ Toque para selecionar uma capa';
}
async function guardar(status) {
  const link = $('link').value.trim(), titulo = $('titulo').value.trim();
  if (!/^https?:\/\/\S+$/i.test(link)) return avisar('Cole um link que comece com http.');
  if (status === 'Publicado' && !titulo) return avisar('Escreva o título antes de publicar.');
  const item = { link, titulo, descricao: $('descricao').value.trim(),
    capa, categoria: $('categoria').value, idioma: $('idioma').value, status };
  if (!await api(editando ? `${CONTEUDOS}/${editando}` : CONTEUDOS, editando ? 'PUT' : 'POST', item)) return;
  ['link','titulo','descricao','capa'].forEach(i => $(i).value = '');
  capa = ''; editando = null; mostrarCapa(); mostrar();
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
        editando = c.id; capa = c.capa;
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
$('enviar').onclick = () => guardar('Aguardando confirmação');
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
// Robô da capa: cola o link, aperta e ele preenche título, descrição e capa
const puxar = document.createElement('button');
puxar.textContent = '🔎 Puxar capa e descrição';
puxar.className = 'ouro';
puxar.onclick = async () => {
  const link = $('link').value.trim();
  if (!link) return avisar('Cole o link primeiro.');
  puxar.disabled = true; puxar.textContent = '🔎 Buscando...';
  const d = await api('/api/admin/puxar', 'POST', { link, categoria: $('categoria').value });
  puxar.disabled = false; puxar.textContent = '🔎 Puxar capa e descrição';
  if (!d) return;
  if (d.titulo) $('titulo').value = d.titulo;
  if (d.descricao) $('descricao').value = d.descricao;
  if (d.capa) { capa = d.capa; mostrarCapa(); }
  avisar(d.capa ? `Capa e descrição puxadas (${d.fonte}). Confira e publique.` : 'Achei o título, mas sem capa. Confira os campos.');
};
$('enviar').after(puxar);

mostrar();

// Volta para a biblioteca sem digitar endereço
const voltar = document.createElement('a');
voltar.href = '/biblioteca.html'; voltar.textContent = '📚 Biblioteca';
voltar.style.cssText = 'position:fixed;top:10px;right:10px;z-index:99;background:linear-gradient(135deg,#7b2ff7,#00c2ff);color:#fff;font-weight:700;padding:10px 14px;border-radius:999px;text-decoration:none;box-shadow:0 4px 16px rgba(0,0,0,.45);font-size:14px';
document.body.appendChild(voltar);
