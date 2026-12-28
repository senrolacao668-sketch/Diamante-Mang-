// Leitor de texto do EPUB: letra de 1 a 14, tema, deslizar e lugar salvo.
// Por enquanto só o administrador vê. Os outros continuam no leitor de sempre.
(() => {
  const original = window.abrirEpub;
  const PX = [12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 31, 34, 38];
  const TEMAS = { claro: ['#ffffff', '#1a1a1a'], sepia: ['#f4ecd8', '#4b382a'], escuro: ['#121212', '#e0e0e0'] };
  const ler = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

  window.abrirEpub = async (area, url) => {
    let eu = {};
    try { eu = await (await fetch('/api/eu')).json(); } catch {}
    if (!eu.admin) return original(area, url);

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
      'p, li, div, span, blockquote, td': { 'font-size': 'inherit !important', 'line-height': '1.6 !important' },
      'body *': { color: 'inherit !important', 'background-color': 'transparent !important' },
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
})();
