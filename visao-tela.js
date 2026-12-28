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

  // Troca a voz para o grupo escolhido (Brasil ou Portugal), sem reler a página
  const GRUPOS = { br: { m: ['pt-BR-AntonioNeural', 'en-US-AndrewMultilingualNeural'], f: ['pt-BR-FranciscaNeural', 'pt-BR-ThalitaMultilingualNeural', 'en-US-AvaMultilingualNeural'] },
    pt: { m: ['pt-PT-DuarteNeural'], f: ['pt-PT-RaquelNeural'] } };
  // Só vozes do grupo marcado. Personagem: voz de homem ou mulher, sempre a mesma para o mesmo nome
  function vozDoBalao(b) {
    const g = GRUPOS[localStorage.getItem('dm-vozes') === 'pt' ? 'pt' : 'br'];
    const escolhida = Narracao.vozAtual();
    const narrador = [...g.m, ...g.f].includes(escolhida) ? escolhida : g[/Antonio|Duarte|Andrew/.test(escolhida) ? 'm' : 'f'][0];
    const lista = g[b.genero];
    if (!lista || /narra|som/i.test(b.tipo)) return narrador;
    if (b.quem === 'desconhecido') return lista[0];
    return lista[[...String(b.quem)].reduce((s, c) => s + c.charCodeAt(0), 0) % lista.length];
  }

  // Botão "Ouvir" da ficha: entra direto na narração dos balões
  window.narrarBaloes = async (item, filho, voltar) => {
    const area = moldura(filho ? filho.nome : item.titulo, voltar);
    carregando(area, 'Abrindo o gibi…');
    try {
      const v = await (await fetch('/api/visao')).json();
      if (!area.isConnected) return;
      if (!v.pode) return area.textContent = 'A narração dos balões ainda não está liberada para a sua conta.';
      narrar({ item, filho }, v.admin, voltar || fecharLeitor);
    } catch { if (area.isConnected) area.textContent = 'Sem conexão. Tente de novo.'; }
  };

  // Acha o balão branco inteiro em volta da caixa da IA (sem gastar leitura)
  function recorte(tela, [y1, x1, y2, x2]) {
    const W = tela.width, H = tela.height;
    const c = { x: x1 * W / 1000, y: y1 * H / 1000, r: x2 * W / 1000, b: y2 * H / 1000 };
    const folga = (fx, fy) => {
      const x = Math.max(0, Math.floor(c.x - fx)), y = Math.max(0, Math.floor(c.y - fy));
      return { x, y, w: Math.max(1, Math.min(W, Math.ceil(c.r + fx)) - x), h: Math.max(1, Math.min(H, Math.ceil(c.b + fy)) - y) };
    };
    const j = folga(Math.max((c.r - c.x) * 0.5, W * 0.05), Math.max((c.b - c.y) * 0.9, H * 0.035));
    const d = tela.getContext('2d').getImageData(j.x, j.y, j.w, j.h).data, visto = new Uint8Array(j.w * j.h);
    const claro = p => d[p * 4] > 225 && d[p * 4 + 1] > 225 && d[p * 4 + 2] > 225;
    let melhor = null;
    for (let s = 0; s < visto.length; s++) {
      if (visto[s] || !claro(s)) continue;
      const m = { n: 0, x: j.w, y: j.h, r: 0, b: 0 }, pilha = [s];
      visto[s] = 1;
      while (pilha.length) {
        const p = pilha.pop(), x = p % j.w, y = (p - x) / j.w;
        m.x = Math.min(m.x, x); m.r = Math.max(m.r, x); m.y = Math.min(m.y, y); m.b = Math.max(m.b, y);
        if (x + j.x >= c.x && x + j.x <= c.r && y + j.y >= c.y && y + j.y <= c.b) m.n++;
        for (const q of [x > 0 && p - 1, x < j.w - 1 && p + 1, y > 0 && p - j.w, y < j.h - 1 && p + j.w])
          if (q !== false && !visto[q] && claro(q)) { visto[q] = 1; pilha.push(q); }
      }
      if (m.n && (!melhor || m.n > melhor.n)) melhor = m;
    }
    // Vazou para fora ou achou pouco: usa a caixa com folga
    const ruim = !melhor || melhor.x === 0 || melhor.y === 0 || melhor.r === j.w - 1 || melhor.b === j.h - 1
      || (melhor.r - melhor.x) * (melhor.b - melhor.y) < (c.r - c.x) * (c.b - c.y) * 0.6;
    if (ruim) return folga((c.r - c.x) * 0.25, Math.max((c.b - c.y) * 0.5, H * 0.03));
    const x = Math.max(0, j.x + melhor.x - 6), y = Math.max(0, j.y + melhor.y - 6);
    return { x, y, w: Math.min(W, j.x + melhor.r + 7) - x, h: Math.min(H, j.y + melhor.b + 7) - y };
  }

  async function narrar({ item, filho, voltar }, admin, sair) {
    const area = moldura(filho ? filho.nome : item.titulo, sair || (() => abrirConteudo(item, filho, voltar)));
    carregando(area, 'Abrindo o gibi…');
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
    const palco = el('div');
    palco.style.cssText = 'flex:1;min-height:0;position:relative';
    folha.style.cssText = 'position:absolute;inset:0;overflow:auto;background:#000;padding-bottom:40%';
    // Texto transparente por cima: o desenho continua aparecendo atrás
    texto.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:40%;overflow:auto;background:rgba(253,248,236,.45);color:#111;text-shadow:0 0 3px #fff,0 0 3px #fff;padding:12px;font-size:17px;font-weight:600;line-height:1.5';
    palco.append(folha, texto);
    let pagina = Math.min(Number(localStorage.getItem(chave + '-pag')) || 1, doc.numPages), pedido = 0, deNovo = false, verPosicao = false, verBalao = false, folhaAtual = null;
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
    // Play de balões: um balão recortado por vez, acompanhando a voz
    const cena = el('div');
    cena.style.cssText = 'position:absolute;inset:0;z-index:1;display:none;flex-direction:column;gap:10px;padding:10px;background:#000;color:#fff';
    cena.onclick = () => Narracao.passo(1);
    palco.append(cena);
    let bal;
    function mostrarBalao() {
      cena.style.display = verBalao ? 'flex' : 'none';
      if (!verBalao) return;
      const falas = folhaAtual?.falas || [], k = falas.findIndex(f => f.style.background);
      if (k < 0) return cena.replaceChildren(el('p', '', 'Aguardando a fala…'));
      const { tela, baloes } = folhaAtual, b = baloes[k];
      const frase = el('div', '', b.texto);
      frase.style.cssText = 'max-height:35%;overflow:auto;font-size:20px;line-height:1.4;text-align:center';
      const conta = el('small', '', `Balão ${k + 1} de ${baloes.length}`);
      let figura;
      if (b.caixa) {
        const r = recorte(tela, b.caixa);
        figura = document.createElement('canvas');
        figura.width = r.w; figura.height = r.h;
        figura.getContext('2d').drawImage(tela, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      } else figura = el('p', '', 'Este balão ainda não tem posição. Feche os balões e toque em ⬚ Posições (gasta 1 leitura).');
      figura.style.cssText = 'flex:1;min-height:0;width:100%;object-fit:contain';
      cena.replaceChildren(conta, figura, frase);
    }
    // A narração pinta a fala atual; o balão troca junto
    new MutationObserver(mudancas => { if (mudancas.some(m => m.target !== texto)) mostrarBalao(); })
      .observe(texto, { subtree: true, attributes: true, attributeFilter: ['style'] });

    if (admin) {
      const b = botaoLeitor('⬚ Posições', () => {
        verPosicao = !verPosicao;
        if (verPosicao) { verBalao = false; cena.style.display = 'none'; bal.textContent = '🎈 Balões'; }
        b.textContent = verPosicao ? '✖ Fechar posições' : '⬚ Posições';
        texto.style.display = verPosicao ? 'none' : '';
        ir(pagina);
      });
      bal = botaoLeitor('🎈 Balões', () => {
        verBalao = !verBalao;
        bal.textContent = verBalao ? '✖ Fechar balões' : '🎈 Balões';
        if (verBalao && verPosicao) { verPosicao = false; b.textContent = '⬚ Posições'; texto.style.display = ''; ir(pagina); }
        mostrarBalao();
      });
      barra.append(b, bal);
    }
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(palco, paginas, barra);

    // Prova: desenha um retângulo numerado em cima de cada balão
    function desenhar(tela, baloes) {
      const molde = el('div');
      molde.style.cssText = 'position:relative';
      molde.append(tela);
      let achados = 0;
      baloes.forEach((b, k) => {
        if (!b.caixa) return;
        achados++;
        const [y1, x1, y2, x2] = b.caixa, q = el('div'), n = el('b', '', String(k + 1));
        q.style.cssText = `position:absolute;box-sizing:border-box;border:2px solid #ff1744;left:${x1 / 10}%;top:${y1 / 10}%;width:${(x2 - x1) / 10}%;height:${(y2 - y1) / 10}%`;
        n.style.cssText = 'position:absolute;left:0;top:0;background:#ff1744;color:#fff;font-size:12px;padding:0 4px';
        q.append(n); molde.append(q);
      });
      folha.replaceChildren(molde);
      numero.textContent = `${pagina}/${doc.numPages} (${achados} de ${baloes.length})`;
    }
    // Na primeira página, a tela de carregamento cobre o leitor até os balões chegarem
    const capa = el('div');
    capa.style.cssText = 'position:absolute;inset:0;z-index:2';
    palco.append(capa);
    let passo = carregando(capa, 'Lendo a página…');
    const pronto = () => { capa.remove(); passo = null; };

    async function ir(n) {
      if (n < 1 || n > doc.numPages) return;
      const meu = ++pedido, forcar = deNovo; deNovo = false;
      Narracao.parar(); play.textContent = '▶';
      folhaAtual = null; mostrarBalao();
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
        passo?.('Preparando os narradores…');
        const r = await fetch(`/api/visao/${item.id}${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pagina: n, direcao, deNovo: forcar, posicao: verPosicao, posicaoSeNova: verBalao, imagem: tela.toDataURL('image/jpeg', 0.75) }) });
        const d = await r.json();
        if (meu !== pedido || !area.isConnected) return;
        if (!r.ok) throw new Error(d.erro);
        // Vendo posições não toca a voz nem vira a página sozinho (não gasta leitura sem querer)
        if (verPosicao) { pronto(); return desenhar(tela, d.baloes); }
        if (!d.baloes.length) pronto();
        if (!d.baloes.length) return texto.textContent = 'Nenhum balão nesta página. Toque em Pág. ▶.';
        const falas = [];
        texto.replaceChildren(...d.baloes.map((b, k) => {
          const bloco = el('div'), quem = el('small', '', `${k + 1}. ${b.quem} · ${b.tipo}`), fala = el('span', '', b.texto);
          bloco.style.marginBottom = '10px'; quem.style.cssText = 'display:block;color:#6b4bb8;font-weight:700';
          fala.dataset.voz = vozDoBalao(b);
          fala.onclick = () => Narracao.ir(k);
          falas.push(fala); bloco.append(quem, fala);
          return bloco;
        }));
        folhaAtual = { tela, baloes: d.baloes, falas };
        Narracao.abrir(falas, chave, on => play.textContent = on ? '⏸' : '▶',
          { inicio: 0, fim: () => ir(pagina + 1), antes: () => ir(pagina - 1), tocou: () => pronto() });
      } catch (e) {
        if (meu !== pedido) return;
        pronto();
        cena.style.display = 'none';
        texto.replaceChildren(el('p', '', e.message || 'Falhou.'), botaoLeitor('Tentar de novo', () => ir(n)));
      }
    }
    ir(pagina);
  }
})();
