// Leitor da casa: tocar em "Ler" abre o PDF aqui. O Drive só entrega o arquivo, por baixo do pano
(() => {
  let atual = null;
  const abrirOriginal = abrirConteudo, previaOriginal = previa;
  window.abrirConteudo = (item, filho, voltar) => { atual = { item, filho, voltar }; return abrirOriginal(item, filho, voltar); };
  window.previa = (area, arquivo) => { lerNitido(atual, area, arquivo); };

  const redondo = (texto, rotulo, acao) => {
    const b = botaoLeitor(texto, acao);
    b.setAttribute('aria-label', rotulo);
    b.style.cssText += ';width:46px;height:46px;padding:0;font-size:22px;flex:none';
    return b;
  };

  // Redesenha a página no tamanho do zoom, por isso o texto não embaça
  async function lerNitido(ctx, area, arquivo) {
    const { item, filho } = ctx;
    area.textContent = 'Abrindo...';
    area.style.cssText += ';display:flex;flex-direction:column;align-items:center;justify-content:center;background:#060a2a';
    const q = filho ? '?' + new URLSearchParams({ item: filho.item, s: filho.s }) : '';
    const url = `/api/pdf/${item.id}${q}`;
    // Mesma página guardada pela narração: dá para alternar entre ler e narrar sem se perder
    const chave = `dm-baloes-${item.id}-${filho?.item || ''}-pag`;
    let doc;
    try {
      doc = await window.abrirPdfGuardado(url);
    } catch (e) {
      if (!area.isConnected) return;
      // Arquivo que não é PDF continua abrindo como antes
      if (e.status === 415) { area.style.display = 'block'; return previaOriginal(area, arquivo); }
      area.replaceChildren(el('p', '', 'Não consegui abrir. Verifique a internet.'),
        botaoLeitor('Tentar de novo', () => lerNitido(ctx, area, arquivo)));
      return;
    }
    if (!area.isConnected) return;
    // Livro lê com letra grande aqui mesmo; a régua (Modo texto) só escolhe o tamanho
    const livroTexto = !/mang|hq|gibi|anime/i.test(item?.categoria || '') && !!window.modoTexto;
    const abrirRegua = () => window.modoTexto(ctx, () => window.abrirConteudo(item, filho, ctx.voltar));
    const vista = el('div'), trilho = el('div'), luz = el('div'), barra = el('div'), numero = el('b');
    vista.style.cssText = 'position:relative;display:flex;flex:1;align-self:stretch;min-height:0;overflow:auto;touch-action:pan-x pan-y';
    trilho.style.cssText = 'align-self:stretch;flex:none;height:3px;background:#1d2858';
    luz.style.cssText = 'height:100%;background:linear-gradient(90deg,#7b2ff7,#00c2ff);transition:width .25s';
    trilho.append(luz);
    barra.style.cssText = 'align-self:stretch;display:flex;justify-content:space-between;align-items:center;gap:6px;padding:8px 12px calc(8px + env(safe-area-inset-bottom));background:#141b3d';
    numero.style.cssText = 'min-width:64px;text-align:center';
    let pagina = Math.min(Number(localStorage.getItem(chave)) || 1, doc.numPages), zoom = 1, pedido = 0, tarefa = null, folha = null, pinca = null, toque = null;
    let letra = null, verImagem = false;
    // Lugar dentro da página, o mesmo que a régua usa
    const lugar = 'dm-texto-' + url;
    const [pagLugar, pontoLugar] = (localStorage.getItem(lugar) || '').split('|').map(Number);
    let ponto = pagLugar === pagina ? pontoLugar || 0 : 0;
    const largura = () => { if (folha) folha.style.width = vista.clientWidth * zoom + 'px'; };
    // Muda o zoom mantendo parado o ponto (x, y) que está sob os dedos
    function aproximar(novo, x = vista.clientWidth / 2, y = vista.clientHeight / 2) {
      if (!folha) return;
      const px = (vista.scrollLeft + x - folha.offsetLeft) / zoom, py = (vista.scrollTop + y - folha.offsetTop) / zoom;
      zoom = Math.max(1, Math.min(4, novo)); largura();
      vista.scrollLeft = px * zoom + folha.offsetLeft - x; vista.scrollTop = py * zoom + folha.offsetTop - y;
    }
    const contar = (t, total) => { numero.textContent = `${pagina} / ${doc.numPages}` + (total > 1 ? ` · ${t + 1}/${total}` : ''); };
    // Zoom só vale para a página em imagem
    const botoesZoom = mostrar => barra.querySelectorAll('[aria-label="Diminuir"],[aria-label="Aumentar"]')
      .forEach(b => { b.style.display = mostrar ? '' : 'none'; });
    async function desenhar() {
      if (letra) return;
      const meu = ++pedido;
      tarefa?.cancel();
      try {
        if (livroTexto && !verImagem) {
          const lista = await window.textoDaPagina(doc, url, pagina).catch(() => null);
          if (meu !== pedido || !area.isConnected) return;
          if (lista) {
            letra = window.folhaDeLetra(lista, ponto, (t, total) => {
              ponto = t / total; localStorage.setItem(lugar, pagina + '|' + ponto); contar(t, total);
            });
            botoesZoom(false);
            vista.replaceChildren(letra.janela);
            return;
          }
          botoesZoom(true); // página só de imagem: mostra como foi impressa
        }
        const p = await doc.getPage(pagina), v1 = p.getViewport({ scale: 1 });
        if (meu !== pedido || !area.isConnected) return;
        // Até 9 milhões de pontos, para não estourar a memória do celular
        const pontos = Math.min(vista.clientWidth * zoom * (window.devicePixelRatio || 1), Math.sqrt(9e6 * v1.width / v1.height));
        const vp = p.getViewport({ scale: pontos / v1.width });
        const nova = document.createElement('canvas');
        nova.width = Math.round(vp.width); nova.height = Math.round(vp.height);
        tarefa = p.render({ canvasContext: nova.getContext('2d'), viewport: vp });
        await tarefa.promise;
        if (meu !== pedido || !area.isConnected) return;
        // Só troca quando a nítida está pronta
        const x = vista.scrollLeft, y = vista.scrollTop;
        nova.style.cssText = 'display:block;flex:none;margin:auto';
        folha = nova; largura(); vista.replaceChildren(nova);
        vista.scrollLeft = x; vista.scrollTop = y;
      } catch {
        if (meu === pedido && !folha) vista.textContent = 'Não consegui desenhar esta página. Toque em ›.';
      }
    }
    function ir(n, noFim) {
      if (n < 1 || n > doc.numPages) return;
      if (n !== pagina) ponto = noFim ? 1 : 0;
      letra = null; verImagem = false;
      pagina = n; zoom = 1; folha = null; vista.replaceChildren(); vista.scrollLeft = vista.scrollTop = 0;
      numero.textContent = `${n} / ${doc.numPages}`; luz.style.width = n / doc.numPages * 100 + '%';
      localStorage.setItem(chave, n);
      desenhar();
    }
    // No livro, ‹ › passam as telas da letra grande antes de trocar de página
    function virar(d) { if (!letra?.virar(d)) ir(pagina + d, d < 0); }
    const dedos = e => {
      const [a, b] = e.touches, c = vista.getBoundingClientRect();
      return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2 - c.left, y: (a.clientY + b.clientY) / 2 - c.top };
    };
    vista.addEventListener('touchstart', e => {
      toque = e.touches.length === 1 && zoom === 1 ? e.touches[0] : null;
      if (e.touches.length === 2) pinca = { d: dedos(e).d, zoom };
    });
    vista.addEventListener('touchmove', e => {
      if (!pinca || e.touches.length !== 2) return;
      e.preventDefault();
      const t = dedos(e);
      aproximar(pinca.zoom * t.d / pinca.d, t.x, t.y);
    }, { passive: false });
    const soltar = e => {
      if (pinca && e.touches.length < 2) { pinca = null; desenhar(); }
      else if (toque && e.type === 'touchend') {
        // Arrastar para o lado vira a página
        const dx = e.changedTouches[0].clientX - toque.clientX, dy = e.changedTouches[0].clientY - toque.clientY;
        if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) virar(dx < 0 ? 1 : -1);
      }
      toque = null;
    };
    vista.addEventListener('touchend', soltar);
    vista.addEventListener('touchcancel', soltar);
    // Dois toques: aproxima ou volta
    vista.ondblclick = e => {
      // No livro, dois toques na letra mostram a página impressa (figuras); virar volta à letra
      if (letra) { letra = null; verImagem = true; botoesZoom(true); vista.replaceChildren(); desenhar(); return; }
      const c = vista.getBoundingClientRect();
      aproximar(zoom > 1 ? 1 : 2.5, e.clientX - c.left, e.clientY - c.top); desenhar();
    };
    barra.append(redondo('‹', 'Página anterior', () => virar(-1)), redondo('−', 'Diminuir', () => { aproximar(zoom / 1.4); desenhar(); }),
      numero, redondo('+', 'Aumentar', () => { aproximar(zoom * 1.4); desenhar(); }), redondo('›', 'Próxima página', () => virar(1)));
    area.style.justifyContent = 'flex-start';
    area.replaceChildren(vista, trilho, barra);
    ir(pagina);
    const linha = el('div');
    linha.style.cssText = 'align-self:stretch;flex:none;display:flex;gap:8px;margin:8px 12px';
    if (livroTexto) {
      const m = botaoLeitor('📖 Modo texto', abrirRegua);
      m.style.cssText += ';flex:1;margin:0';
      linha.append(m);
      area.insertBefore(linha, trilho);
    }
    // A narração que já existia continua, agora dentro do leitor
    fetch('/api/visao').then(r => r.json()).then(v => {
      if (!v.pode || !vista.isConnected) return;
      const b = botaoLeitor('🎧 Narrar balões', () => narrar(ctx, v.admin));
      b.style.cssText += ';flex:1;margin:0';
      linha.prepend(b);
      area.insertBefore(linha, trilho);
      const cheia = botaoCheia();
      if (cheia && v.admin && ehQuadrinho(item)) cheia.onclick = () => {
        narrar(ctx, true, null, true);
        leitorEl.requestFullscreen?.()?.catch?.(() => {});
      };
    }).catch(() => {});
  }

  const ehQuadrinho = item => /hq|mang|gibi/i.test(item?.categoria || '');
  const botaoCheia = () => [...(leitorEl?.querySelectorAll('button') || [])].find(b => b.textContent.includes('Tela Cheia'));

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

  // Separa os quadros da página pelas faixas brancas (ou pretas) entre eles. Não gasta leitura.
  function quadros(tela, direcao = 'ltr') {
    const MAX_LARGURA_ANALISE = 1100;
    const SENSIBILIDADE = 50;
    const AREA_MINIMA = 0.006;
    const contextoOriginal = tela?.getContext?.('2d');
    if (!contextoOriginal || !tela.width || !tela.height) {
      return [{ x: 0, y: 0, w: tela?.width || 0, h: tela?.height || 0 }];
    }
    const escala = Math.min(1, MAX_LARGURA_ANALISE / tela.width);
    const largura = Math.max(1, Math.round(tela.width * escala));
    const altura = Math.max(1, Math.round(tela.height * escala));
    const analise = document.createElement('canvas');
    analise.width = largura;
    analise.height = altura;
    const contexto = analise.getContext('2d', { willReadFrequently: true });
    if (!contexto) return [{ x: 0, y: 0, w: tela.width, h: tela.height }];
    contexto.drawImage(tela, 0, 0, largura, altura);
    const pixels = contexto.getImageData(0, 0, largura, altura).data;
    const raiz = { x: 0, y: 0, w: largura, h: altura };
    const branco = (r, g, b) => r > 214 && g > 214 && b > 214 && Math.max(r, g, b) - Math.min(r, g, b) < 34;
    const preto = (r, g, b) => r < 42 && g < 42 && b < 42 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
    function pontuacaoDaLinha(eixo, indice, regiao) {
      const inicio = eixo === 'horizontal' ? regiao.x : regiao.y;
      const fim = eixo === 'horizontal' ? regiao.x + regiao.w : regiao.y + regiao.h;
      const passo = Math.max(1, Math.floor((fim - inicio) / 180));
      let claros = 0, escuros = 0, total = 0;
      for (let posicao = inicio; posicao < fim; posicao += passo) {
        const x = eixo === 'horizontal' ? posicao : indice;
        const y = eixo === 'horizontal' ? indice : posicao;
        if (x < 0 || x >= largura || y < 0 || y >= altura) continue;
        const pixel = (y * largura + x) * 4;
        const r = pixels[pixel], g = pixels[pixel + 1], b = pixels[pixel + 2];
        if (branco(r, g, b)) claros++;
        if (preto(r, g, b)) escuros++;
        total++;
      }
      return total ? Math.max(claros, escuros) / total : 0;
    }
    function encontrarEspaco(regiao, eixo) {
      const inicio = eixo === 'horizontal' ? regiao.y : regiao.x;
      const fim = eixo === 'horizontal' ? regiao.y + regiao.h : regiao.x + regiao.w;
      const minimo = Math.max(2, Math.round((SENSIBILIDADE / 100) * 5));
      const limiar = 0.7 + SENSIBILIDADE / 1000;
      const espacos = [];
      let comeco = -1, soma = 0, quantidade = 0;
      function finalizar(final) {
        if (comeco < 0) return;
        if (final - comeco >= minimo) espacos.push({ comeco, final, nota: soma / Math.max(1, quantidade) });
        comeco = -1; soma = 0; quantidade = 0;
      }
      for (let indice = inicio + 3; indice < fim - 3; indice++) {
        const nota = pontuacaoDaLinha(eixo, indice, regiao);
        if (nota >= limiar) { if (comeco < 0) comeco = indice; soma += nota; quantidade++; }
        else finalizar(indice);
      }
      finalizar(fim - 3);
      return espacos.sort((a, b) => (b.nota * (b.final - b.comeco)) - (a.nota * (a.final - a.comeco)))[0] || null;
    }
    function removerMargem(regiao) {
      const resultado = { ...regiao };
      const limiar = 0.88 + SENSIBILIDADE / 1000;
      let mudou = true;
      while (mudou) {
        mudou = false;
        if (resultado.h > 20 && pontuacaoDaLinha('horizontal', resultado.y, resultado) >= limiar) { resultado.y += 1; resultado.h -= 1; mudou = true; }
        if (resultado.h > 20 && pontuacaoDaLinha('horizontal', resultado.y + resultado.h - 1, resultado) >= limiar) { resultado.h -= 1; mudou = true; }
        if (resultado.w > 20 && pontuacaoDaLinha('vertical', resultado.x, resultado) >= limiar) { resultado.x += 1; resultado.w -= 1; mudou = true; }
        if (resultado.w > 20 && pontuacaoDaLinha('vertical', resultado.x + resultado.w - 1, resultado) >= limiar) { resultado.w -= 1; mudou = true; }
      }
      return resultado;
    }
    function dividir(regiao, profundidade = 0) {
      const atual = removerMargem(regiao);
      if (profundidade >= 8 || atual.w < 80 || atual.h < 80) return [atual];
      const horizontal = encontrarEspaco(atual, 'horizontal');
      const vertical = encontrarEspaco(atual, 'vertical');
      const candidatos = [
        horizontal ? { eixo: 'horizontal', espaco: horizontal } : null,
        vertical ? { eixo: 'vertical', espaco: vertical } : null
      ].filter(Boolean);
      if (!candidatos.length) return [atual];
      candidatos.sort((a, b) => (b.espaco.nota * (b.espaco.final - b.espaco.comeco)) - (a.espaco.nota * (a.espaco.final - a.espaco.comeco)));
      const escolhido = candidatos[0];
      const corte = Math.round((escolhido.espaco.comeco + escolhido.espaco.final) / 2);
      if (escolhido.eixo === 'horizontal') {
        const cima = { x: atual.x, y: atual.y, w: atual.w, h: corte - atual.y };
        const baixo = { x: atual.x, y: corte, w: atual.w, h: atual.y + atual.h - corte };
        if (cima.h < 45 || baixo.h < 45) return [atual];
        return [...dividir(cima, profundidade + 1), ...dividir(baixo, profundidade + 1)];
      }
      const esquerda = { x: atual.x, y: atual.y, w: corte - atual.x, h: atual.h };
      const direita = { x: corte, y: atual.y, w: atual.x + atual.w - corte, h: atual.h };
      if (esquerda.w < 45 || direita.w < 45) return [atual];
      return [...dividir(esquerda, profundidade + 1), ...dividir(direita, profundidade + 1)];
    }
    function ordenar(lista) {
      if (!lista.length) return [];
      const menores = lista.map(q => q.h);
      const tolerancia = Math.max(24, Math.min(...menores) * 0.28);
      const linhas = [];
      [...lista].sort((a, b) => a.y - b.y || a.x - b.x).forEach(q => {
        const linha = linhas.find(itens => Math.abs(itens[0].y - q.y) <= tolerancia);
        if (linha) linha.push(q); else linhas.push([q]);
      });
      return linhas.sort((a, b) => Math.min(...a.map(q => q.y)) - Math.min(...b.map(q => q.y)))
        .flatMap(linha => linha.sort((a, b) => direcao === 'rtl' ? b.x - a.x : a.x - b.x));
    }
    const detectados = dividir(raiz);
    const areaMinima = largura * altura * AREA_MINIMA;
    const resultado = detectados.filter(q => q.w * q.h >= areaMinima)
      .map(q => ({ x: Math.round(q.x / escala), y: Math.round(q.y / escala), w: Math.round(q.w / escala), h: Math.round(q.h / escala) }));
    return ordenar(resultado.length ? resultado : [{ x: 0, y: 0, w: tela.width, h: tela.height }]);
  }
  // Segue a moldura clara: parte de volta do balão e pinta o desenho até bater no contorno do quadro
  function porMoldura(tela, [y1, x1, y2, x2]) {
    const W = tela.width, H = tela.height, d = tela.getContext('2d').getImageData(0, 0, W, H).data;
    const claro = new Uint8Array(W * H), muro = new Uint8Array(W * H), visto = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) claro[p] = d[p * 4] > 175 && d[p * 4 + 1] > 175 && d[p * 4 + 2] > 175;
    for (let p = 0; p < W * H; p++) if (claro[p]) for (const q of [p, p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H) muro[q] = 1; // fecha frestas
    const bx = x1 * W / 1000, by = y1 * H / 1000, br = x2 * W / 1000, bb = y2 * H / 1000, m = Math.max(12, W * 0.025);
    let melhor = null;
    for (let y = Math.max(0, by - m | 0); y < Math.min(H, bb + m); y += 4) for (let x = Math.max(0, bx - m | 0); x < Math.min(W, br + m); x += 4) {
      const s = y * W + x;
      if (muro[s] || visto[s] || (x > bx && x < br && y > by && y < bb)) continue;
      const c = { n: 0, perto: 0, x: W, y: H, r: 0, b: 0 }, pilha = [s];
      visto[s] = 1;
      while (pilha.length) {
        const p = pilha.pop(), px = p % W, py = (p - px) / W;
        c.n++; c.x = Math.min(c.x, px); c.r = Math.max(c.r, px); c.y = Math.min(c.y, py); c.b = Math.max(c.b, py);
        if (px >= bx - m && px <= br + m && py >= by - m && py <= bb + m) c.perto++;
        for (const q of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, p - W, p + W])
          if (q >= 0 && q < W * H && !muro[q] && !visto[q]) { visto[q] = 1; pilha.push(q); }
      }
      if (!melhor || c.perto > melhor.perto) melhor = c;
    }
    if (!melhor) return null;
    // O balão faz parte do quadro, mesmo quando passa um pouco da moldura
    const x = Math.max(0, Math.min(melhor.x, bx) - 4), y = Math.max(0, Math.min(melhor.y, by) - 4);
    const q = { x, y, w: Math.min(W, Math.max(melhor.r, br) + 5) - x, h: Math.min(H, Math.max(melhor.b, bb) + 5) - y };
    const area = q.w * q.h / (W * H);
    return area > 0.03 && area < 0.6 && melhor.n > (melhor.r - melhor.x) * (melhor.b - melhor.y) * 0.4 ? q : null;
  }

  // O quadro onde está o balão. Sem divisão clara, mostra um pedaço grande em volta dele.
  function quadroDo(tela, lista, [y1, x1, y2, x2]) {
    const W = tela.width, H = tela.height, cx = (x1 + x2) * W / 2000, cy = (y1 + y2) * H / 2000;
    const q = lista.find(q => cx >= q.x && cx <= q.x + q.w && cy >= q.y && cy <= q.y + q.h);
    if (q && q.w * q.h < W * H * 0.4) return q;
    lista.porBalao ||= {};
    const m = lista.porBalao[[y1, x1, y2, x2]] ??= porMoldura(tela, [y1, x1, y2, x2]);
    if (m) return m;
    if (q && q.w * q.h < W * H * 0.65) return q;
    const w = W * 0.7, h = Math.min(H, w * 1.3);
    return { x: Math.max(0, Math.min(W - w, cx - w / 2)), y: Math.max(0, Math.min(H - h, cy - h / 3)), w, h };
  }

  async function narrar({ item, filho, voltar }, admin, sair, comQuadros) {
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
    // Play quadro a quadro: um quadro por vez, acompanhando a voz
    const cena = el('div');
    cena.style.cssText = 'position:absolute;inset:0;z-index:1;display:none;background:#000;color:#fff';
    let controles = false, sumir, proxima = () => {};
    // Nos quadros os botões somem; tocar embaixo mostra por 6 segundos
    const barras = () => { paginas.style.display = barra.style.display = verBalao && !controles ? 'none' : 'flex'; };
    cena.onclick = e => {
      const c = cena.getBoundingClientRect();
      if (e.clientY > c.bottom - c.height * 0.18) {
        controles = !controles; clearTimeout(sumir);
        if (controles) sumir = setTimeout(() => { controles = false; barras(); }, 6000);
        return barras();
      }
      if (!folhaAtual?.falas) return;
      if (mudo) { clearTimeout(mudo.relogio); return mudo.seguir(); }
      if (folhaAtual.falas.length) Narracao.passo(1); else proxima();
    };
    palco.append(cena);
    let bal;
    function mostrarBalao() {
      if (!verBalao) pararMudos();
      cena.style.display = verBalao ? 'block' : 'none';
      barras();
      if (!verBalao || !folhaAtual) return; // enquanto a página carrega, fica o quadro anterior
      const { tela, falas, baloes } = folhaAtual;
      if (!falas?.length) {
        const inteira = document.createElement('canvas');
        inteira.width = tela.width; inteira.height = tela.height;
        inteira.getContext('2d').drawImage(tela, 0, 0);
        inteira.style.cssText = 'width:100%;height:100%;object-fit:contain';
        const aviso = el('small', '', falas ? 'Sem falas. Toque na imagem para seguir.' : 'Preparando a voz…');
        aviso.style.cssText = 'position:absolute;left:6px;top:6px;padding:2px 8px;border-radius:8px;background:rgba(0,0,0,.7)';
        return cena.replaceChildren(inteira, aviso);
      }
      if (mudo) return; // mostrando quadros sem fala
      const k = Math.max(0, falas.findIndex(f => f.style.background)), b = baloes[k];
      const meu = quadroDaFala(k);
      // Antes desta fala há quadros sem balão? Pausa a voz, mostra e continua
      const antes = meu ? semFala().filter(q => q.i < meu.i) : [];
      if (antes.length && play.textContent === '⏸') {
        Narracao.alternar();
        return mostrarMudos(antes, () => { if (play.textContent !== '⏸') Narracao.alternar(); mostrarBalao(); });
      }
      if (meu) folhaAtual.vistos.add(meu.i);
      const r = !b.caixa ? { x: 0, y: 0, w: tela.width, h: tela.height } : quadroDo(tela, folhaAtual.quadros, b.caixa);
      desenharQuadro(r, b.texto, `Fala ${k + 1} de ${baloes.length}` + (b.caixa ? '' : ' (sem posição: página inteira)'));
    }
    function desenharQuadro(r, texto, rotulo) {
      const { tela } = folhaAtual;
      const figura = document.createElement('canvas');
      figura.width = Math.round(r.w); figura.height = Math.round(r.h);
      figura.getContext('2d').drawImage(tela, r.x, r.y, r.w, r.h, 0, 0, figura.width, figura.height);
      figura.style.cssText = 'width:100%;height:100%;object-fit:contain';
      const frase = el('div', '', texto);
      frase.style.cssText = 'position:absolute;left:0;right:0;bottom:0;max-height:30%;overflow:auto;padding:8px 12px;background:transparent;color:#fff;font-size:18px;font-weight:700;line-height:1.35;text-align:center;text-shadow:0 0 3px #000,0 0 3px #000,0 0 6px #000,0 0 6px #000';
      const conta = el('small', '', rotulo);
      conta.style.cssText = 'position:absolute;left:6px;top:6px;padding:2px 8px;border-radius:8px;background:rgba(0,0,0,.7)';
      cena.replaceChildren(figura, frase, conta);
      clarear(figura, tela, r);
    }
    // Nitidez: redesenha só este quadro direto do PDF, no tamanho da tela. Até ficar pronto, vale o recorte.
    let nitido = null;
    function clarear(figura, tela, r) {
      if (!tela.pdf) return;
      const { pagina: p, escala } = tela.pdf, dpr = window.devicePixelRatio || 1;
      // No máximo 4x e 4 milhões de pontos, para não estourar a memória do celular
      const k = Math.min(cena.clientWidth * dpr / r.w, cena.clientHeight * dpr / r.h, 4, Math.sqrt(4e6 / (r.w * r.h)));
      if (!(k > 1.05)) return; // o recorte já tem pontos suficientes
      const chave = [r.x, r.y, r.w, r.h, k].join();
      if (nitido?.tela !== tela || nitido.chave !== chave) {
        nitido?.tarefa?.cancel();
        const atual = nitido = { tela, chave, canvas: document.createElement('canvas') };
        atual.canvas.width = Math.round(r.w * k); atual.canvas.height = Math.round(r.h * k);
        atual.canvas.style.cssText = figura.style.cssText;
        const falhou = () => { if (nitido === atual) nitido = null; };
        try {
          atual.tarefa = p.render({ canvasContext: atual.canvas.getContext('2d'),
            viewport: p.getViewport({ scale: escala * k, offsetX: -r.x * k, offsetY: -r.y * k }) });
          atual.tarefa.promise.then(() => { atual.pronto = true; atual.alvo.replaceWith(atual.canvas); }).catch(falhou);
        } catch { return falhou(); } // se der errado, fica o recorte de sempre
      }
      nitido.alvo = figura;
      if (nitido.pronto) figura.replaceWith(nitido.canvas);
    }
    // Quadro (com o número na ordem de leitura) onde está a fala k
    function quadroDaFala(k) {
      const c = folhaAtual.baloes[k]?.caixa;
      folhaAtual.quadros ||= quadros(folhaAtual.tela, direcao);
      folhaAtual.vistos ||= new Set();
      if (!c) return null;
      const q = quadroDo(folhaAtual.tela, folhaAtual.quadros, c), i = folhaAtual.quadros.indexOf(q);
      return i < 0 ? null : { i, q };
    }
    // Quadros sem nenhum balão, ainda não mostrados. Só quando todas as falas têm posição.
    function semFala() {
      const { tela, baloes, quadros: lista, vistos } = folhaAtual;
      if (lista.length < 2 || !baloes.every(b => b.caixa)) return [];
      const com = new Set(baloes.map((b, k) => quadroDaFala(k)?.i)), pagina = tela.width * tela.height;
      return lista.map((q, i) => ({ q, i })).filter(({ q, i }) => !com.has(i) && !vistos.has(i) && q.w * q.h > pagina * 0.04 && q.w * q.h < pagina * 0.65);
    }
    let mudo = null;
    function mostrarMudos(fila, depois) {
      clearTimeout(mudo?.relogio);
      const atual = fila.shift();
      if (!atual) { mudo = null; return depois(); }
      folhaAtual.vistos.add(atual.i);
      desenharQuadro(atual.q, '', 'Quadro sem fala');
      const seguir = () => mostrarMudos(fila, depois);
      mudo = { seguir, relogio: setTimeout(seguir, 2500) };
    }
    const pararMudos = () => { clearTimeout(mudo?.relogio); mudo = null; };
    // A narração pinta a fala atual; o balão troca junto
    new MutationObserver(mudancas => { if (mudancas.some(m => m.target !== texto)) mostrarBalao(); })
      .observe(texto, { subtree: true, attributes: true, attributeFilter: ['style'] });

    if (admin) {
      const b = botaoLeitor('⬚ Posições', () => {
        verPosicao = !verPosicao;
        if (verPosicao) { verBalao = false; cena.style.display = 'none'; bal.textContent = '🎬 Quadros'; }
        b.textContent = verPosicao ? '✖ Fechar posições' : '⬚ Posições';
        texto.style.display = verPosicao ? 'none' : '';
        ir(pagina);
      });
      bal = botaoLeitor('🎬 Quadros', () => {
        verBalao = !verBalao;
        bal.textContent = verBalao ? '✖ Fechar quadros' : '🎬 Quadros';
        if (verBalao && verPosicao) { verPosicao = false; b.textContent = '⬚ Posições'; texto.style.display = ''; ir(pagina); }
        mostrarBalao();
        // Página já aberta sem posição: busca agora
        if (verBalao && folhaAtual && !folhaAtual.baloes.some(x => x.caixa)) ir(pagina);
      });
      barra.append(b, bal);
      if (comQuadros) bal.click();
    }
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(palco, paginas, barra);
    // Tela Cheia também liga os quadros
    if (admin) botaoCheia()?.addEventListener('click', () => { if (!verBalao) bal.click(); });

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
      if (!doc || n < 1 || n > doc.numPages) return;
      const meu = ++pedido, forcar = deNovo; deNovo = false;
      Narracao.parar(); play.textContent = '▶';
      folhaAtual?.tela.pdf?.pagina.cleanup(); // solta a memória da página anterior
      pararMudos(); folhaAtual = null; mostrarBalao();
      proxima = () => ir(n + 1);
      pagina = n; numero.textContent = `${n}/${doc.numPages}`; localStorage.setItem(chave + '-pag', n);
      texto.textContent = 'Lendo os balões... pode levar um pouco.';
      try {
        const p = await doc.getPage(n), v1 = p.getViewport({ scale: 1 });
        const vp = p.getViewport({ scale: Math.min(1100 / v1.width, 1800 / v1.height) });
        const tela = document.createElement('canvas');
        tela.width = vp.width; tela.height = vp.height;
        await p.render({ canvasContext: tela.getContext('2d'), viewport: vp }).promise;
        p.cleanup();
        tela.pdf = { pagina: p, escala: vp.scale };
        if (meu !== pedido || !area.isConnected) return;
        tela.style.cssText = 'display:block;width:100%';
        folha.replaceChildren(tela); folha.scrollTop = 0;
        passo?.('Preparando os narradores…');
        if (verBalao) { folhaAtual = { tela }; pronto(); mostrarBalao(); }
        const imagem = tela.toDataURL('image/jpeg', 0.75);
        const pedir = posicao => fetch(`/api/visao/${item.id}${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pagina: n, direcao, deNovo: forcar && !posicao, posicao: posicao || verPosicao, posicaoSeNova: verBalao, imagem }) });
        const r = await pedir(false);
        let d = await r.json();
        // Nos quadros, página antiga sem posição é relida sozinha. Se falhar, fica o texto que já tinha.
        if (r.ok && admin && verBalao && !verPosicao && meu === pedido && d.baloes.length && !d.baloes.some(b => b.caixa)) {
          passo?.('Enquadrando os balões…');
          texto.textContent = 'Enquadrando os balões...';
          try { const r2 = await pedir(true); if (r2.ok) d = await r2.json(); } catch {}
        }
        if (meu !== pedido || !area.isConnected) return;
        if (!r.ok) throw new Error(d.erro);
        // Vendo posições não toca a voz nem vira a página sozinho (não gasta leitura sem querer)
        if (verPosicao) { pronto(); return desenhar(tela, d.baloes); }
        if (!d.baloes.length) pronto();
        if (!d.baloes.length) { folhaAtual = { tela, baloes: [], falas: [] }; mostrarBalao(); }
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
          { inicio: 0, fim: () => {
            const sobra = verBalao && folhaAtual?.vistos ? semFala() : [];
            if (sobra.length) return mostrarMudos(sobra, () => ir(pagina + 1));
            ir(pagina + 1);
          }, antes: () => ir(pagina - 1), tocou: () => pronto() });
        mostrarBalao();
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
