// Boas-vindas, perfil, foto, termos, sugestão e sinal de presença
(() => {
  let p = null;
  const api = async (u, b) => { const r = await fetch(u, b && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); const d = await r.json(); if (!r.ok) throw new Error(d.erro); return d; };
  const no = (tag, css, txt) => { const e = el(tag, '', txt); e.style.cssText = css; return e; };
  const CAMPO = 'width:100%;padding:14px;border-radius:14px;border:2px solid #2f7bff;background:#0d1650;color:#fff;font:inherit;margin:6px 0';
  const salvar = async dados => { try { await api('/api/perfil', dados); Object.assign(p, dados); return true; } catch { avisar('Não consegui salvar. Tente de novo.'); } };
  function formulario() {
    const tela = no('div', 'position:fixed;inset:0;z-index:250;background:#060a2a;color:#fff;overflow:auto;padding:20px');
    const nome = no('input', CAMPO); nome.placeholder = 'Nome para usar no site'; nome.maxLength = 40; nome.value = p.nome;
    const marcados = new Set(p.interesses), grade = no('div', 'display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0');
    categorias.forEach(([cat, icone]) => {
      const b = no('button', '', `${icone || '📘'} ${cat}`);
      const pintar = () => b.style.cssText = `padding:22px 6px;border-radius:18px;color:#fff;font-size:17px;border:3px solid ${marcados.has(cat) ? '#f5b301' : '#2f7bff'};background:${marcados.has(cat) ? '#3b2a8c' : '#0d1650'}`;
      b.onclick = () => { marcados.has(cat) ? marcados.delete(cat) : marcados.add(cat); pintar(); };
      pintar(); grade.append(b);
    });
    const ok = botaoLeitor('Salvar', async () => { if (await salvar({ nome: nome.value.trim(), interesses: [...marcados] })) tela.remove(); });
    const pular = botaoLeitor('Pular', async () => { await salvar({}); tela.remove(); });
    ok.style.cssText += ';width:100%;padding:16px;margin:6px 0;font-size:18px'; pular.style.cssText += ';width:100%;padding:16px;font-size:18px';
    tela.append(no('h2', '', '👋 Bem-vindo(a)!'), nome, no('p', 'margin:8px 0', 'O que você procura ler?'), grade, ok, pular);
    document.body.append(tela);
  }
  const reduzir = arquivo => new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 96; const m = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 96, 96); URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', 0.7)); };
    img.onerror = falha; img.src = URL.createObjectURL(arquivo);
  });
  const TERMOS = 'Guardamos seu e-mail, o nome e a foto que você escolher, seus interesses, o que está lendo e o tempo de leitura, para o site funcionar e ser melhorado. A senha é protegida e não guardamos seu IP. Suas sugestões são privadas. Você pode trocar seus dados aqui e pedir a exclusão da conta pela caixa de sugestões. Use o site com respeito; contas que abusarem podem ser bloqueadas.';
  const configOriginal = abrirConfig;
  window.abrirConfig = () => {
    configOriginal();
    const caixa = document.body.lastElementChild?.firstElementChild;
    if (!caixa || !p || p.admin) return;
    const bloco = no('div', 'border:1px solid #2f7bff;border-radius:14px;padding:12px;margin:10px 0');
    const foto = no('img', 'width:72px;height:72px;border-radius:50%;object-fit:cover;background:#101c55'); foto.src = p.foto || '/img/diamante.jpg';
    const escolher = no('input', CAMPO); escolher.type = 'file'; escolher.accept = 'image/*';
    escolher.onchange = async () => { try { const f = await reduzir(escolher.files[0]); if (await salvar({ foto: f })) foto.src = f; } catch { avisar('Não consegui abrir a foto.'); } };
    const sugestao = no('textarea', CAMPO); sugestao.placeholder = 'Sugestão, pedido ou problema (só o Mestre vê)'; sugestao.rows = 3;
    const termos = no('p', 'display:none;line-height:1.5;font-size:14px', TERMOS);
    bloco.append(no('h3', '', '👤 ' + (p.nome || 'Meu perfil')), foto, escolher,
      botaoLeitor('✏️ Nome e interesses', formulario),
      sugestao, botaoLeitor('💬 Enviar sugestão', async () => { try { await api('/api/sugestao', { texto: sugestao.value }); sugestao.value = ''; avisar('Recebido, obrigado!'); } catch (e) { avisar(e.message); } }),
      botaoLeitor('📄 Termos e privacidade', () => termos.style.display = termos.style.display === 'none' ? 'block' : 'none'), termos);
    caixa.insertBefore(bloco, caixa.children[1] || null);
  };
  const sinal = () => { if (p && !p.admin && !document.hidden) api('/api/perfil/sinal', { lendo: leitorEl?.querySelector('b')?.textContent || '' }).catch(() => {}); };
  api('/api/perfil').then(d => { p = d; if (!d.admin && !d.formulario) formulario(); sinal(); }).catch(() => {});
  setInterval(sinal, 30000);
})();
