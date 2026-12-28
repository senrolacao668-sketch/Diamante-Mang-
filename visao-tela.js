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
    let pagina = Math.min(Number(localStorage.getItem(chave + '-pag')) || 1, doc.numPages), pedido = 0, deNovo = false, verPosicao = false;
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
    if (admin) {
      const b = botaoLeitor('⬚ Posições', () => {
        verPosicao = !verPosicao;
        b.textContent = verPosicao ? '✖ Fechar posições' : '⬚ Posições';
        texto.style.display = verPosicao ? 'none' : '';
        ir(pagina);
      });
      barra.append(b);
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
          body: JSON.stringify({ pagina: n, direcao, deNovo: forcar, posicao: verPosicao, imagem: tela.toDataURL('image/jpeg', 0.75) }) });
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
        Narracao.abrir(falas, chave, on => play.textContent = on ? '⏸' : '▶',
          { inicio: 0, fim: () => ir(pagina + 1), antes: () => ir(pagina - 1), tocou: () => pronto() });
      } catch (e) {
        if (meu !== pedido) return;
        pronto();
        texto.replaceChildren(el('p', '', e.message || 'Falhou.'), botaoLeitor('Tentar de novo', () => ir(n)));
      }
    }
    ir(pagina);
  }
})();
