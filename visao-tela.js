// Botão "Narrar balões": só aparece com o PDF aberto no leitor
(() => {
  let atual = null;
  const abrirOriginal = abrirConteudo, previaOriginal = previa;
  window.abrirConteudo = (item, filho, voltar) => { atual = { item, filho, voltar }; return abrirOriginal(item, filho, voltar); };
  window.previa = (area, arquivo) => {
    previaOriginal(area, arquivo);
    const quadro = area.firstChild, ctx = atual;
    fetch('/api/visao').then(r => r.json()).then(v => {
      if (!v.pode || !quadro.isConnected) return;
      area.style.cssText += ';display:flex;flex-direction:column';
      quadro.style.flex = '1'; quadro.style.minHeight = '0';
      const b = botaoLeitor('🎧 Narrar balões', () => narrar(ctx, v.admin));
      b.style.cssText += ';margin:8px 12px';
      area.append(b);
    }).catch(() => {});
  };

  async function narrar({ item, filho, voltar }, admin) {
    const area = moldura(filho ? filho.nome : item.titulo, () => abrirConteudo(item, filho, voltar));
    area.textContent = 'Abrindo o gibi...';
    const q = filho ? '?' + new URLSearchParams({ item: filho.item, s: filho.s }) : '';
    const chave = `dm-baloes-${item.id}-${filho?.item || ''}`;
    let direcao = localStorage.getItem('dm-dir-' + item.id) || (/mang/i.test(item.categoria) ? 'rtl' : 'ltr');
    let doc;
    try {
      const BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
      await script(BASE + 'pdf.min.js');
      pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
      doc = await pdfjsLib.getDocument({ url: `/api/pdf/${item.id}${q}`, isEvalSupported: false, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1048576 }).promise;
    } catch {
      const motivo = await fetch(`/api/pdf/${item.id}${q}`, { headers: { Range: 'bytes=0-0' } }).then(r => r.ok ? null : r.json()).catch(() => null);
      return area.textContent = motivo?.erro || 'Não consegui abrir este PDF.';
    }
    if (!area.isConnected) return;
    const faixa = () => { const d = el('div'); d.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:space-around;align-items:center;gap:6px;padding:6px;background:#141b3d'; return d; };
    const folha = el('div'), texto = el('div'), paginas = faixa(), barra = faixa(), numero = el('b');
    folha.style.cssText = 'flex:3;min-height:0;overflow:auto;background:#000';
    texto.style.cssText = 'flex:2;min-height:0;overflow:auto;background:#fdf8ec;color:#1c1a17;padding:12px;font-size:17px;line-height:1.5';
    let pagina = Math.min(Number(localStorage.getItem(chave + '-pag')) || 1, doc.numPages), pedido = 0, deNovo = false;
    const play = botaoLeitor('▶', () => Narracao.alternar());
    const vel = el('select');
    [['Lenta', -20], ['Normal', 0], ['Rápida', 25]].forEach(([n, v]) => vel.add(new Option(n, v, v === 0, v === 0)));
    vel.onchange = () => Narracao.velocidade(Number(vel.value));
    const rotulo = () => direcao === 'rtl' ? '⬅ Mangá' : 'Gibi ➡';
    const sentido = botaoLeitor(rotulo(), () => {
      direcao = direcao === 'rtl' ? 'ltr' : 'rtl'; sentido.textContent = rotulo();
      localStorage.setItem('dm-dir-' + item.id, direcao); ir(pagina);
    });
    paginas.append(botaoLeitor('◀ Pág.', () => ir(pagina - 1)), numero, botaoLeitor('Pág. ▶', () => ir(pagina + 1)), sentido);
    if (admin) paginas.append(botaoLeitor('↻', () => { deNovo = true; ir(pagina); }));
    paginas.style.cssText += ';flex-wrap:nowrap;gap:4px';
    paginas.querySelectorAll('button').forEach(b => b.style.cssText += ';padding:8px 10px;font-size:13px;min-height:0;min-width:0;white-space:nowrap');
    barra.append(botaoLeitor('⏮', () => Narracao.passo(-1)), play, botaoLeitor('⏭', () => Narracao.passo(1)), vel);
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(folha, texto, paginas, barra);

    async function ir(n) {
      if (n < 1 || n > doc.numPages) return;
      const meu = ++pedido, forcar = deNovo; deNovo = false;
      Narracao.parar(); play.textContent = '▶';
      pagina = n; numero.textContent = `${n}/${doc.numPages}`; localStorage.setItem(chave + '-pag', n);
      texto.textContent = 'Lendo os balões... pode levar um pouco.';
      try {
        const p = await doc.getPage(n), v1 = p.getViewport({ scale: 1 });
        const vp = p.getViewport({ scale: Math.min(1100 / v1.width, 1800 / v1.height) });
        const tela = document.createElement('canvas');
        tela.width = vp.width; tela.height = vp.height;
        await p.render({ canvasContext: tela.getContext('2d'), viewport: vp }).promise;
        p.cleanup();
        if (meu !== pedido || !area.isConnected) return;
        tela.style.cssText = 'display:block;width:100%';
        folha.replaceChildren(tela); folha.scrollTop = 0;
        const r = await fetch(`/api/visao/${item.id}${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pagina: n, direcao, deNovo: forcar, imagem: tela.toDataURL('image/jpeg', 0.75) }) });
        const d = await r.json();
        if (meu !== pedido || !area.isConnected) return;
        if (!r.ok) throw new Error(d.erro);
        if (!d.baloes.length) return texto.textContent = 'Nenhum balão nesta página. Toque em Pág. ▶.';
        const falas = [];
        texto.replaceChildren(...d.baloes.map((b, k) => {
          const bloco = el('div'), quem = el('small', '', `${k + 1}. ${b.quem} · ${b.tipo}`), fala = el('span', '', b.texto);
          bloco.style.marginBottom = '10px'; quem.style.cssText = 'display:block;color:#6b4bb8;font-weight:700';
          if (b.voz) fala.dataset.voz = b.voz;
          fala.onclick = () => Narracao.ir(k);
          falas.push(fala); bloco.append(quem, fala);
          return bloco;
        }));
        Narracao.abrir(falas, chave, on => play.textContent = on ? '⏸' : '▶',
          { inicio: 0, fim: () => ir(pagina + 1), antes: () => ir(pagina - 1) });
      } catch (e) {
        if (meu !== pedido) return;
        texto.replaceChildren(el('p', '', e.message || 'Falhou.'), botaoLeitor('Tentar de novo', () => ir(n)));
      }
    }
    ir(pagina);
  }
})();
