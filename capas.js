// Compressor de capas: mesma tela, mesmo endereço, imagem menor. Acesse /capas
const sharp = require('sharp');
sharp.cache(false); sharp.concurrency(1); // poupa a memória do Render
module.exports = (app, db, { soAdmin }) => {
  const cont = db.collection('conteudos'), cfg = db.collection('capas_cfg');
  const pendente = { temCapa: true, $expr: { $ne: ['$capaMin', '$versao'] } };
  const menor = b64 => sharp(Buffer.from(b64, 'base64')).rotate().resize({ width: 400, withoutEnlargement: true })
    .flatten({ background: '#ffffff' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
  const kb = b64 => Math.round(b64.length / 1024);
  let rodando = false, erro = '';
  async function passo() {
    if (rodando) return;
    rodando = true;
    try {
      while ((await cfg.findOne({ _id: 'capas' }))?.ligado) {
        const lote = await cont.find(pendente, { projection: { capaDados: 1, versao: 1 } }).limit(10).toArray();
        if (!lote.length) break;
        for (const c of lote) {
          const set = { capaMin: c.versao };
          try {
            const nova = (await menor(c.capaDados)).toString('base64');
            if (nova.length < c.capaDados.length * 0.9) set.capaDados = nova; // só troca se ganhar de verdade
          } catch (e) { erro = 'Uma capa não abriu e ficou como estava.'; }
          // se a capa mudou enquanto isso, não grava por cima
          await cont.updateOne({ _id: c._id, versao: c.versao }, { $set: set });
        }
      }
    } catch (e) { erro = e.message; console.error('Capas:', e.message); }
    rodando = false;
  }
  setInterval(passo, 60000).unref(); // capas novas também são comprimidas depois de ligado
  const rota = (m, u, f) => app[m](u, soAdmin, async (req, res) => { try { await f(req, res); } catch (e) { res.status(500).json({ erro: e.message }); } });
  rota('get', '/api/capas', async (req, res) => {
    const s = await db.command({ dbStats: 1 });
    res.json({ banco: Math.round((s.dataSize + s.indexSize) / 1048576), falta: await cont.countDocuments(pendente),
      total: await cont.countDocuments({ temCapa: true }), ligado: !!(await cfg.findOne({ _id: 'capas' }))?.ligado, erro });
  });
  rota('get', '/api/capas/teste', async (req, res) => {
    const amostra = await cont.aggregate([{ $match: pendente }, { $sample: { size: 6 } }, { $project: { titulo: 1, capaDados: 1 } }]).toArray();
    res.json(await Promise.all(amostra.map(async c => {
      const nova = (await menor(c.capaDados)).toString('base64');
      return { titulo: c.titulo, antes: c.capaDados, depois: nova, kbAntes: kb(c.capaDados), kbDepois: kb(nova) };
    })));
  });
  rota('post', '/api/capas/ligar', async (req, res) => {
    await cfg.updateOne({ _id: 'capas' }, { $set: { ligado: !!req.body?.ligado } }, { upsert: true });
    passo(); res.json({ ok: true });
  });
  app.get('/capas', soAdmin, (req, res) => res.type('html').send(PAGINA));
};
const PAGINA = `<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Capas</title>
<style>body{background:#060a2a;color:#fff;font:16px system-ui;padding:12px}button,a{border:1px solid #2f7bff;background:#0d1650;color:#fff;border-radius:999px;padding:11px 15px;margin:4px;font:inherit;text-decoration:none;display:inline-block}.p{display:flex;gap:8px}.p div{flex:1}.p img{width:100%}</style>
<a href="/admin">⬅ Admin</a><h2>🗜️ Comprimir capas</h2><p id="s">Carregando...</p><button id="t">👀 Testar em 6</button><button id="c">▶ Comprimir todas</button><button id="x">⏸ Pausar</button><div id="l"></div>
<script>
const $=i=>document.getElementById(i);
const api=async(u,b)=>{const r=await fetch(u,b&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});const j=await r.json();if(!r.ok)throw Error(j.erro);return j};
async function ver(){const d=await api('/api/capas');$('s').textContent='Banco: '+d.banco+' MB de 512 • capas para conferir: '+d.falta+' de '+d.total+(d.ligado?(d.falta?' • comprimindo...':' • pronto'):' • parado')+(d.erro?' • '+d.erro:'')}
$('t').onclick=async()=>{$('l').textContent='Preparando...';const a=await api('/api/capas/teste');$('l').replaceChildren(...a.map(c=>{const d=document.createElement('div');d.append(Object.assign(document.createElement('p'),{textContent:c.titulo}));const p=document.createElement('div');p.className='p';for(const[n,b,k]of[['Antes',c.antes,c.kbAntes],['Depois',c.depois,c.kbDepois]]){const q=document.createElement('div'),i=new Image();i.src='data:image/'+(b.startsWith('iVBO')?'png':'jpeg')+';base64,'+b;q.append(n+': '+k+' KB',i);p.append(q)}d.append(p);return d}))};
$('c').onclick=async()=>{if(confirm('Comprimir todas? Depois não dá para voltar às capas originais.')){await api('/api/capas/ligar',{ligado:true});ver()}};
$('x').onclick=async()=>{await api('/api/capas/ligar',{ligado:false});ver()};
ver().catch(e=>$('s').textContent=e.message);setInterval(()=>ver().catch(()=>{}),5000);
</script>`;
