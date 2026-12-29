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
    // O botão Modo texto fica ao lado do Narrar balões, no visao-tela.js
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
  async function guardado(url, n) {
    const d = await fetch(url.replace('/api/pdf/', '/api/leitura-pagina/') + (url.includes('?') ? '&' : '?') + 'pagina=' + n).then(r => r.json()).catch(() => null);
    return d?.baloes?.length ? d.baloes.map(b => b.texto) : null;
  }
  // Olha a página atual e as seguintes: tem texto para a régua?
  window.temTexto = async (doc, url, atual) => {
    for (let n = atual; n <= Math.min(doc.numPages, atual + 4); n++) {
      try {
        const p = await doc.getPage(n), t = (await p.getTextContent()).items.map(x => x.str || '').join('');
        p.cleanup();
        if ((t.match(/\p{L}/gu)?.length || 0) > 100 || (await guardado(url, n))) return true;
      } catch {}
    }
    return false;
  };
  async function modoTexto({ item, filho, voltar }, pronto, verOriginal) {
    const area = moldura(filho ? filho.nome : item.titulo, voltar || fecharLeitor);
    area.textContent = 'Abrindo o texto…';
    const url = `/api/pdf/${item.id}` + (filho ? '?' + new URLSearchParams({ item: filho.item, s: filho.s }) : '');
    let doc = pronto;
    try {
      if (!doc) {
      const BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
      await script(BASE + 'pdf.min.js');
      pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
      doc = await pdfjsLib.getDocument({ url, isEvalSupported: false, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1048576 }).promise;
      }
    } catch {
      if (area.isConnected) area.textContent = 'Não consegui abrir o texto deste arquivo. Toque em Voltar.';
      return;
    }
    if (!area.isConnected) return doc.destroy();
    livro = doc; // o Voltar fecha o arquivo

    let nivel = Math.min(14, Math.max(1, Number(ler('dm-letra')) || 6));
    let tema = TEMAS[ler('dm-tema')] ? ler('dm-tema') : 'claro';
    const chave = 'dm-texto-' + url;
    let [pagina, ponto] = (ler(chave) || '1|0').split('|').map(Number);
    ponto = ponto || 0; // parte da página já lida, de 0 a 1
    // Mesma página do leitor original e da narração
    const chavePag = `dm-baloes-${item.id}-${filho?.item || ''}-pag`, comum = Number(ler(chavePag));
    if (comum && comum !== pagina) { pagina = comum; ponto = 0; }
    pagina = Math.min(Math.max(1, pagina || 1), doc.numPages);
    let telaAtual = 0, total = 1, pedido = 0, carregandoPagina = false;

    const topo = el('div'), janela = el('div'), texto = el('div'), barra = el('div'), conta = el('span');
    topo.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 10px;background:#141b3d;color:#fff';
    janela.style.cssText = 'flex:1;min-height:0;overflow:hidden;padding:14px 0;touch-action:none';
    texto.style.cssText = 'height:100%;box-sizing:border-box;padding:0 16px;column-gap:32px;column-fill:auto;line-height:1.6;font-family:Georgia,serif;overflow-wrap:break-word';
    barra.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;background:#141b3d;color:#fff;font-size:13px;text-align:center';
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
    barra.append(botaoLeitor('◀ Anterior', () => virar(-1)), conta, botaoLeitor('Próxima ▶', () => virar(1)));
    // Para ver figuras e a página como foi impressa
    if (verOriginal) topo.append(botaoLeitor('📄', verOriginal));
    topo.lastChild.setAttribute('aria-label', 'Página original');
    janela.append(texto);
    area.style.cssText += ';display:flex;flex-direction:column';
    area.replaceChildren(topo, janela, barra);

    const pintar = () => { [janela.style.background, janela.style.color] = TEMAS[tema]; };
    const salvar = () => { gravar(chave, pagina + '|' + ponto); gravar(chavePag, pagina); };
    function mostrar() {
      texto.style.transform = `translateX(${-telaAtual * janela.clientWidth}px)`;
      conta.textContent = `Página ${pagina} de ${doc.numPages}, tela ${telaAtual + 1} de ${total}`;
    }
    // Refaz as telas e continua no mesmo trecho
    function medir() {
      const w = janela.clientWidth;
      if (!w) return;
      texto.style.fontSize = PX[nivel - 1] + 'px';
      texto.style.columnWidth = (w - 32) + 'px';
      total = Math.max(1, Math.round(texto.scrollWidth / w));
      telaAtual = Math.min(total - 1, Math.floor(ponto * total + 0.001));
      mostrar();
    }
    async function abrirPagina(n, noFim) {
      const meu = ++pedido;
      carregandoPagina = true;
      pagina = n; telaAtual = 0; total = 1;
      texto.textContent = 'Lendo a página…';
      mostrar();
      let lista = [];
      try {
        const p = await doc.getPage(n);
        lista = paragrafos((await p.getTextContent()).items);
        p.cleanup();
        // Página escaneada: usa o texto que a leitura em lote já guardou
        if (!/\p{L}{2}/u.test(lista.join(''))) lista = (await guardado(url, n)) || lista;
      } catch { lista = ['Não consegui ler esta página. Passe para a próxima ou volte.']; }
      if (meu !== pedido || !area.isConnected) return;
      if (!/\p{L}{2}/u.test(lista.join(''))) lista = ['Esta página não tem texto (é imagem). Passe para a próxima, ou toque em 📄 para ver a página original.'];
      texto.replaceChildren(...lista.map(t => { const x = el('p', '', t); x.style.margin = '0 0 .8em'; return x; }));
      if (noFim) ponto = 1;
      medir();
      ponto = telaAtual / total;
      carregandoPagina = false;
      salvar();
    }
    function virar(d) {
      if (carregandoPagina) return;
      const nova = telaAtual + d;
      if (nova >= 0 && nova < total) {
        telaAtual = nova; ponto = nova / total; mostrar(); salvar();
      } else if (pagina + d >= 1 && pagina + d <= doc.numPages) {
        ponto = 0; abrirPagina(pagina + d, d < 0);
      }
    }
    regua.oninput = () => { numero.textContent = regua.value; };
    regua.onchange = () => { nivel = Number(regua.value); gravar('dm-letra', nivel); medir(); };
    let x = null, y = 0;
    janela.ontouchstart = e => { x = e.touches.length === 1 ? e.touches[0].clientX : null; y = e.touches[0].clientY; };
    janela.ontouchend = e => {
      if (x === null) return;
      const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) virar(dx < 0 ? 1 : -1);
    };
    new ResizeObserver(() => { if (!carregandoPagina) medir(); }).observe(janela);
    pintar();
    abrirPagina(pagina);
  }
})();
