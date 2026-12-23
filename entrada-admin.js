document.getElementById('f').onsubmit = async e => {
  e.preventDefault();
  const aviso = document.getElementById('aviso');
  aviso.textContent = 'Entrando...';
  try {
    const r = await fetch('/api/admin/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senha: document.getElementById('senha').value }) });
    if (r.ok) return location.reload();
    aviso.textContent = (await r.json()).erro;
  } catch { aviso.textContent = 'Sem conexão. Tente de novo.'; }
};
