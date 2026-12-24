'use strict';
// Narracao Diamante Manga - Edge TTS (sem chave) - Turquesa 23/12/2026
// So acrescenta: rota nova, nao mexe em nada existente.
const express = require('express');
const router = express.Router();

const VOZES = {
  'pt-BR-AntonioNeural':   { nome: 'Antonio (Brasil)',    genero: 'masculina' },
  'pt-BR-FranciscaNeural': { nome: 'Francisca (Brasil)',  genero: 'feminina'  },
  'pt-PT-DuarteNeural':    { nome: 'Duarte (Portugal)',   genero: 'masculina' },
  'pt-PT-RaquelNeural':    { nome: 'Raquel (Portugal)',   genero: 'feminina'  },
};
Object.assign(VOZES, {
  'pt-BR-ThalitaMultilingualNeural': { nome: 'Thalita (Brasil)', genero: 'feminina' },
  'en-US-AvaMultilingualNeural':     { nome: 'Ava (multilíngue)', genero: 'feminina' },
  'en-US-AndrewMultilingualNeural':  { nome: 'Andrew (multilíngue)', genero: 'masculina' },
});
const VOZ_PADRAO = 'pt-BR-FranciscaNeural';
const MAX_CARACTERES = 1200;                 // um pedaco por chamada
const TETO_DIA = parseInt(process.env.NARRACAO_TETO_DIA || '3000', 10);

let ttsPromise = null;
function pegarTTS() {
  if (!ttsPromise) {
    ttsPromise = import('@andresaya/edge-tts').then(({ EdgeTTS }) =>
      new EdgeTTS({ timeout: 30000 }));
  }
  return ttsPromise;
}

// Contador do dia (protege o servico; zera na virada e no restart)
let diaAtual = new Date().toISOString().slice(0, 10);
let usadosHoje = 0;
function dentroDoTeto() {
  const hoje = new Date().toISOString().slice(0, 10);
  if (hoje !== diaAtual) { diaAtual = hoje; usadosHoje = 0; }
  return usadosHoje < TETO_DIA;
}

// Cache pequeno em memoria: mesmo pedaco+voz nao gera duas vezes
const cache = new Map();
const CACHE_MAX = 60;
function cachePegar(chave) { return cache.get(chave); }
function cacheGuardar(chave, audio) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(chave, audio);
}

// Limpeza leve do texto (sem IA): espacos, cabecalho solto, pagina
function limparTexto(t) {
  return String(t || '')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_CARACTERES);
}

// GET /api/narracao/vozes -> quadro pra tela montar o seletor
router.get('/vozes', (req, res) => {
  res.json({ vozes: Object.entries(VOZES).map(([id, v]) => ({ id, ...v })),
             padrao: VOZ_PADRAO });
});

// GET /api/narracao/teste -> prova no Render, voz por voz (sem audio)
router.get('/teste', async (req, res) => {
  const tts = await pegarTTS();
  const resultado = {};
  for (const id of Object.keys(VOZES)) {
    try {
      const r = await tts.generate('Olá, teste de narração do Diamante Mangá.', id);
      resultado[id] = { ok: true, bytes: r.audio.length, duracaoSeg: r.duration };
    } catch (e) {
      resultado[id] = { ok: false, erro: String(e && e.message || e).slice(0, 160) };
    }
  }
  res.json(resultado);
});

// POST /api/narracao  { texto, voz, velocidade } -> MP3 do pedaco
// velocidade: -50 a 100 (0 = normal). Player manda pedaco a pedaco.
router.post('/', express.json({ limit: '64kb' }), async (req, res) => {
  const texto = limparTexto(req.body && req.body.texto);
  const voz = VOZES[req.body && req.body.voz] ? req.body.voz : VOZ_PADRAO;
  let velocidade = Number(req.body && req.body.velocidade) || 0;
  velocidade = Math.max(-50, Math.min(100, velocidade));
  if (!texto) return res.status(400).json({ erro: 'texto vazio' });
  if (!dentroDoTeto()) return res.status(429).json({ erro: 'teto do dia atingido' });

  const chave = voz + '|' + velocidade + '|' + texto;
  const guardado = cachePegar(chave);
  if (guardado) { res.type('audio/mpeg'); return res.send(guardado); }

  try {
    const tts = await pegarTTS();
    const r = await tts.generate(texto, voz, { rate: velocidade + '%' });
    const audio = Buffer.from(r.audio);
    if (!audio.length) throw new Error('audio vazio');
    usadosHoje++;
    cacheGuardar(chave, audio);
    res.type('audio/mpeg');
    res.set('Cache-Control', 'private, max-age=3600');
    return res.send(audio);
  } catch (e) {
    console.warn('[narracao]', voz, String(e && e.message || e).slice(0, 200));
    return res.status(502).json({ erro: 'voz nao respondeu, tenta de novo' });
  }
});

module.exports = router;
