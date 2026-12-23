const $ = id => document.getElementById(id);

// ===== LIGUE OS BOTÕES AQUI =====
function aoEntrar(email, senha) {
  // coloque aqui o login de verdade (ex.: Firebase ou Supabase)
  $('aviso').textContent = 'Tela pronta! O login ainda não está ligado.';
}
function aoCriarConta() {
  // coloque aqui a abertura do cadastro (ex.: location.href = 'cadastro.html')
  $('aviso').textContent = 'O cadastro ainda não está ligado.';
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
