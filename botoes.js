const $ = id => document.getElementById(id);

// ===== LIGUE OS BOTÕES AQUI =====
async function enviar(rota, email, senha, sucesso) {
  $('aviso').textContent = 'Aguarde...';
  try {
    const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, senha }) });
    const d = await r.json();
    if (r.ok) sucesso(); else $('aviso').textContent = d.erro;
  } catch { $('aviso').textContent = 'Sem conexão. Tente de novo.'; }
}
function aoEntrar(email, senha) {
  enviar('/api/entrar', email, senha, () => location.href = '/biblioteca.html');
}
function aoCriarConta() {
  const email = $('email').value.trim(), senha = $('senha').value;
  if (!email || !senha) return $('aviso').textContent = 'Preencha e-mail e senha e toque em Criar minha conta.';
  enviar('/api/cadastro', email, senha, () => $('aviso').textContent = 'Pedido enviado! Aguarde a aprovação.');
}
// ================================

$('form').addEventListener('submit', e => {
  e.preventDefault();
  if (!$('email').value.trim() || !$('email').checkValidity()) {
    $('aviso').textContent = 'Digite um e-mail válido.';
  } else if (!$('senha').value) {
    $('aviso').textContent = 'Digite sua senha.';
  } else {
    aoEntrar($('email').value.trim(), $('senha').value);
  }
});
$('criar').addEventListener('click', aoCriarConta);
$('olho').addEventListener('click', () => {
  const ver = $('senha').type === 'password';
  $('senha').type = ver ? 'text' : 'password';
  $('olho').classList.toggle('visivel', ver);
  $('olho').setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
});
