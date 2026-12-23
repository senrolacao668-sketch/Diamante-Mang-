const $ = id => document.getElementById(id);
// MODO DE TESTE: salva só neste aparelho. Depois troque ler/salvar pela sua API (Render + MongoDB).
const ler = chave => { try { return JSON.parse(localStorage.getItem(chave)) || []; } catch { return []; } };
const salvar = (chave, v) => {
  try { localStorage.setItem(chave, JSON.stringify(v)); return true; }
  catch { avisar('Não consegui salvar neste aparelho.'); return false; }
};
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
function guardar(status) {
  const link = $('link').value.trim(), titulo = $('titulo').value.trim();
  if (!/^https?:\/\/\S+$/i.test(link)) return avisar('Cole um link que comece com http.');
  if (status === 'Publicado' && !titulo) return avisar('Escreva o título antes de publicar.');
  const item = { id: editando || Date.now(), link, titulo: titulo || 'Sem título', descricao: $('descricao').value.trim(),
    capa, categoria: $('categoria').value, idioma: $('idioma').value, status };
  if (!salvar('dm-conteudos', [item, ...ler('dm-conteudos').filter(c => c.id !== item.id)])) return;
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
function mostrar() {
  const conteudos = ler('dm-conteudos'), pedidos = ler('dm-pedidos');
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
      ['Excluir', 'nao', () => { if (confirm('Apagar este conteúdo?')) { salvar('dm-conteudos', ler('dm-conteudos').filter(x => x.id !== c.id)); mostrar(); } }]];
    if (c.status !== 'Publicado') botoes.unshift(['Confirmar', 'sim', () => {
      salvar('dm-conteudos', ler('dm-conteudos').map(x => x.id === c.id ? { ...x, status: 'Publicado' } : x)); mostrar();
    }]);
    linha($('lista'), [img, el('b', '', c.titulo), el('p', '', c.descricao), el('p', '', `${c.idioma} | ${c.categoria} | ${c.status}`)], botoes);
  });
  // Cada pedido: {email, status}. O cadastro (servidor) é que vai criar esses pedidos.
  pedidos.forEach(p => {
    const decidir = status => () => { salvar('dm-pedidos', ler('dm-pedidos').map(x => x.email === p.email ? { ...x, status } : x)); mostrar(); };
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
mostrar();
