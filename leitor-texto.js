// Leitor de texto do EPUB e do PDF: letra de 1 a 14, tema, deslizar e lugar salvo.
// Vale para todos os usuários. Mangá, HQ e gibi continuam no leitor de páginas.
(() => {
  const PX = [12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 31, 34, 38];
  const TEMAS = { claro: ['#ffffff', '#1a1a1a'], sepia: ['#f4ecd8', '#4b382a'], escuro: ['#121212', '#e0e0e0'] };
  const ler = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

  window.abrirEpub = async (area, url) => {
    await script('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
    await script('https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js');
    const r = await fetch(url);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Não consegui baixar o EPUB.');
    const dados = await r.arrayBuffer();
    if (!area.isConnected) return;

    let nivel = Math.min(14, Math.max(1, Number(ler('dm-letra')) || 6));
    let tema = TEMAS[ler('dm-tema')] ? ler('dm-tema') : 'claro';
    const chave = 'dm-lugar-' + url;
    let lugar = ler(chave), ajustando = false, espera;

    const topo = el('div'), pagina = el('div'), barra = el('div'), conta = el('span', '', 'Abrindo…');
    topo.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 10px;background:#141b3d;color:#fff';
    pagina.style.cssText = 'flex:1;min-height:0;overflow:hidden';
    barra.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;background:#141b3d;color:#fff;font-size:13px';
    const regua = el('input'), numero = el('b', '', String(nivel));
    Object.assign(regua, { type: 'range', min: 1, max: 14, value: nivel });
    regua.setAttribute('aria-label', 'Tamanho da letra');
    regua.style.cssText = 'flex:1;min-width:0;height:32px';
    numero.style.cssText = 'min-width:20px;text-align:center';
    const botaoTema = botaoLeitor('Tema', () => {
      const nomes = Object.keys(TEMAS);
      tema = nomes[(nomes.indexOf(tema) + 1) % nomes.length];
      gravar('dm-tema', tema);
      aplicar();
    });
    topo.append(el('span', '', 'A-'), regua, el('span', '', 'A+'), numero, botaoTema);
    barra.append(botaoLeitor('◀ Anterior', () => virar('prev')), conta, botaoLeitor('Próxima ▶', () => virar('next')));
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(topo, pagina, barra);

    const book = livro = ePub(dados);
    const tela = book.renderTo(pagina, { width: '100%', height: '100%', flow: 'paginated', spread: 'none' });
    tela.themes.default({
      // Todo elemento segue a régua, mesmo quando o livro fixa o tamanho por dentro
      'body *': { 'font-size': 'inherit !important', 'line-height': '1.6 !important', color: 'inherit !important', 'background-color': 'transparent !important' },
      'body h1': { 'font-size': '1.5em !important' },
      'body h2': { 'font-size': '1.3em !important' },
      'body h3': { 'font-size': '1.15em !important' },
      'body sup, body sub': { 'font-size': '0.75em !important' },
      'img, svg': { 'max-width': '100% !important' }
    });
    const estilo = () => {
      const [fundo, letra] = TEMAS[tema];
      pagina.style.background = fundo;
      tela.themes.override('color', letra, true);
      tela.themes.override('background', fundo, true);
      tela.themes.override('font-size', PX[nivel - 1] + 'px', true);
    };
    // Volta para o mesmo trecho depois de mudar a letra ou o tema
    async function aplicar() {
      ajustando = true;
      clearTimeout(espera);
      estilo();
      await tela.display(lugar || undefined);
      espera = setTimeout(() => { ajustando = false; }, 400);
    }
    function virar(lado) {
      ajustando = false;
      tela[lado]();
    }
    regua.oninput = () => { numero.textContent = regua.value; };
    regua.onchange = () => { nivel = Number(regua.value); gravar('dm-letra', nivel); aplicar(); };

    let x = 0, y = 0;
    tela.on('touchstart', e => { x = e.changedTouches[0].screenX; y = e.changedTouches[0].screenY; });
    tela.on('touchend', e => {
      const dx = e.changedTouches[0].screenX - x, dy = e.changedTouches[0].screenY - y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) virar(dx < 0 ? 'next' : 'prev');
    });
    tela.on('relocated', loc => {
      const d = loc.start.displayed;
      conta.textContent = `Parte ${loc.start.index + 1} de ${book.spine.length}, tela ${d.page} de ${d.total}`;
      if (!ajustando) { lugar = loc.start.cfi; gravar(chave, lugar); }
    });

    estilo();
    try { await tela.display(lugar || undefined); }
    catch { lugar = null; await tela.display(); }
  };

  // ===== PDF: botão "Modo texto" ao lado do leitor de sempre =====
  let atual = null;
  const abrirAntes = window.abrirConteudo, previaAntes = window.previa;
  window.abrirConteudo = (item, filho, voltar) => { atual = { item, filho, voltar }; return abrirAntes(item, filho, voltar); };
  window.previa = (area, arquivo) => {
    previaAntes(area, arquivo);
    const ctx = atual;
    if (!ctx || /hq|mang|gibi/i.test(ctx.item.categoria || '')) return; // Modo texto é só para livro
    // O botão Modo texto (régua) fica ao lado do Narrar balões, no visao-tela.js
  };

  // Junta as linhas do PDF em parágrafos
  function paragrafos(itens) {
    const linhas = itens.map(x => (x.str || '') + (x.hasEOL ? '\n' : '')).join('')
      .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const larga = Math.max(0, ...linhas.map(l => l.length));
    const lista = [];
    let junto = '';
    for (const l of linhas) {
      junto = /\p{L}-$/u.test(junto) && /^\p{Ll}/u.test(l) ? junto.slice(0, -1) + l : junto ? junto + ' ' + l : l;
      if (/[.!?…:"”]$/.test(l) && l.length < larga * 0.8) { lista.push(junto); junto = ''; }
    }
    if (junto) lista.push(junto);
    return lista;
  }

  window.modoTexto = modoTexto;

  // O último PDF aberto fica guardado: ler, régua e Voltar não baixam tudo de novo
  let aberto = null;
  window.abrirPdfGuardado = url => {
    if (aberto?.url === url) return aberto.promessa;
    aberto?.promessa.then(d => d.destroy()).catch(() => {});
    const novo = aberto = { url };
    novo.promessa = (async () => {
      const BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
      await script(BASE + 'pdf.min.js');
      pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
      return pdfjsLib.getDocument({ url, isEvalSupported: false, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1048576 }).promise;
    })();
    // Deu erro: a próxima tentativa abre do começo
    novo.promessa.catch(() => { if (aberto === novo) aberto = null; });
    return novo.promessa;
  };
  async function guardado(url, n) {
    const d = await fetch(url.replace('/api/pdf/', '/api/leitura-pagina/') + (url.includes('?') ? '&' : '?') + 'pagina=' + n).then(r => r.json()).catch(() => null);
    return d?.baloes?.length ? d.baloes.map(b => b.texto) : null;
  }
  // Texto de uma página do PDF, ou null quando ela é só imagem
  window.textoDaPagina = async (doc, url, n) => {
    const p = await doc.getPage(n);
    let lista = paragrafos((await p.getTextContent()).items);
    p.cleanup();
    // Página escaneada: usa o texto que a leitura em lote já guardou
    if (!/\p{L}{2}/u.test(lista.join(''))) lista = (await guardado(url, n)) || [];
    return /\p{L}{2}/u.test(lista.join('')) ? lista : null;
  };
  const paragrafo = t => { const x = el('p', '', t); x.style.margin = '0 0 .8em'; return x; };

  // Letra grande na tela de leitura, com o tamanho e o tema salvos na régua.
  // Divide em telas inteiras: não corta linha e não precisa arrastar.
  window.folhaDeLetra = (lista, ponto, mudou) => {
    const nivel = Math.min(14, Math.max(1, Number(ler('dm-letra')) || 6));
    const [fundo, cor] = TEMAS[ler('dm-tema')] || TEMAS.claro;
    const janela = el('div'), texto = el('div');
    janela.style.cssText = `align-self:stretch;flex:1;min-width:0;overflow:hidden;box-sizing:border-box;padding:14px 0;touch-action:none;background:${fundo};color:${cor};text-align:left`;
    texto.style.cssText = `height:100%;box-sizing:border-box;padding:0 16px;column-gap:32px;column-fill:auto;line-height:1.6;font-family:Georgia,serif;overflow-wrap:break-word;font-size:${PX[nivel - 1]}px`;
    texto.append(...lista.map(paragrafo));
    janela.append(texto);
    let tela = 0, total = 1, w = 0;
    const mostrar = () => { texto.style.transform = `translateX(${-tela * w}px)`; mudou(tela, total); };
    new ResizeObserver(() => {
      w = janela.clientWidth; // número inteiro: as telas não saem do lugar
      if (!w) return;
      texto.style.width = w + 'px';
      texto.style.columnWidth = (w - 32) + 'px';
      total = Math.max(1, Math.round(texto.scrollWidth / w));
      tela = Math.min(total - 1, Math.floor(ponto * total + 0.001));
      mostrar();
    }).observe(janela);
    return {
      janela,
      // false: acabaram as telas desta página
      virar(d) {
        const nova = tela + d;
        if (nova < 0 || nova >= total) return false;
        tela = nova; ponto = nova / total; mostrar();
        return true;
      }
    };
  };

  // Régua: só escolhe o tamanho e o tema. A leitura é na tela do livro.
  async function modoTexto({ item, filho, voltar }, confirmar) {
    const area = moldura(filho ? filho.nome : item.titulo, confirmar || voltar || fecharLeitor);
    area.textContent = 'Abrindo o texto…';
    const url = `/api/pdf/${item.id}` + (filho ? '?' + new URLSearchParams({ item: filho.item, s: filho.s }) : '');
    let doc;
    try {
      doc = await window.abrirPdfGuardado(url);
    } catch {
      if (area.isConnected) area.textContent = 'Não consegui abrir o texto deste arquivo. Toque em Voltar.';
      return;
    }
    if (!area.isConnected) return;

    let nivel = Math.min(14, Math.max(1, Number(ler('dm-letra')) || 6));
    let tema = TEMAS[ler('dm-tema')] ? ler('dm-tema') : 'claro';
    const chave = 'dm-texto-' + url;
    let [pagina, ponto] = (ler(chave) || '1|0').split('|').map(Number);
    ponto = ponto || 0; // parte da página já lida, de 0 a 1
    // Mesma página do leitor original e da narração
    const chavePag = `dm-baloes-${item.id}-${filho?.item || ''}-pag`, comum = Number(ler(chavePag));
    if (comum && comum !== pagina) { pagina = comum; ponto = 0; }
    pagina = Math.min(Math.max(1, pagina || 1), doc.numPages);
    let telaAtual = 0, total = 1, carregandoPagina = false;

    const topo = el('div'), janela = el('div'), texto = el('div');
    topo.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 10px;background:#141b3d;color:#fff';
    janela.style.cssText = 'flex:1;min-height:0;overflow:hidden;padding:14px 0;touch-action:none';
    texto.style.cssText = 'height:100%;box-sizing:border-box;padding:0 16px;column-gap:32px;column-fill:auto;line-height:1.6;font-family:Georgia,serif;overflow-wrap:break-word';
    const regua = el('input'), numero = el('b', '', String(nivel));
    Object.assign(regua, { type: 'range', min: 1, max: 14, value: nivel });
    regua.setAttribute('aria-label', 'Tamanho da letra');
    regua.style.cssText = 'flex:1;min-width:0;height:32px';
    topo.append(el('span', '', 'A-'), regua, el('span', '', 'A+'), numero, botaoLeitor('Tema', () => {
      const nomes = Object.keys(TEMAS);
      tema = nomes[(nomes.indexOf(tema) + 1) % nomes.length];
      gravar('dm-tema', tema);
      pintar();
    }));
    topo.append(botaoLeitor('✓ Voltar', confirmar));
    janela.append(texto);
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(topo, janela);

    const pintar = () => { [janela.style.background, janela.style.color] = TEMAS[tema]; };
    function mostrar() {
      texto.style.transform = `translateX(${-telaAtual * janela.clientWidth}px)`;
    }
    // Refaz as telas e continua no mesmo trecho
    function medir() {
      const w = janela.clientWidth;
      if (!w) return;
      texto.style.width = w + 'px';
      texto.style.fontSize = PX[nivel - 1] + 'px';
      texto.style.columnWidth = (w - 32) + 'px';
      total = Math.max(1, Math.round(texto.scrollWidth / w));
      telaAtual = Math.min(total - 1, Math.floor(ponto * total + 0.001));
      mostrar();
    }
    // Mostra a página onde a pessoa parou, como amostra da letra
    async function abrirAmostra() {
      carregandoPagina = true;
      texto.textContent = 'Lendo a página…';
      const lista = await window.textoDaPagina(doc, url, pagina).catch(() => null)
        || ['Arraste a régua para escolher o tamanho da letra. Depois toque em ✓ Voltar para continuar lendo o livro.'];
      if (!area.isConnected) return;
      texto.replaceChildren(...lista.map(paragrafo));
      carregandoPagina = false;
      medir();
    }
    regua.oninput = () => { numero.textContent = regua.value; };
    regua.onchange = () => { nivel = Number(regua.value); gravar('dm-letra', nivel); medir(); };
    new ResizeObserver(() => { if (!carregandoPagina) medir(); }).observe(janela);
    pintar();
    abrirAmostra();
  }
})();
