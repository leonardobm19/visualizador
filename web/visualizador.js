/* Visualizador de Wired: draws G-Presets presets, :ep exports and viewer packages in Habbo's isometric view,
   with the furni pictures from the game, explains every wired box, and lets anyone build and configure stacks
   by hand and save them as a package or as a real G-Presets preset.
   Works on a web server (reads dados/sprites.json and dados/wired.json) or as one standalone HTML file
   (window.VW_EMBUTIDO carries the pictures, the box names and the package). No libraries. */
(function () {
  'use strict';

  var MEIO_W = 32, MEIO_H = 16, Z_PX = 32, ESP_CHAO = 5;   // ESP_CHAO: thickness of the floor slab, in pixels
  var CORES = { mao: '#e5484d', conferir: '#f5a524', info: '#3b82f6', ok: '#6b7280' };
  var COR_BUSCA = '#4cc2ff', COR_SEL = '#ffffff', COR_LIGADO = '#4cc2ff';
  var TIPOS = { triggers: 'Ativador', conditions: 'Condição', effects: 'Efeito', addons: 'Extra',
                selectors: 'Seletor', variables: 'Variável' };
  var ALTURA = { triggers: 0.65, conditions: 0.65, effects: 0.65, addons: 0.37, selectors: 1.0, variables: 1.2 };
  var DONO = { '0': 'mobi', '1': 'usuário', '-10': 'global', '-20': 'contexto' };
  // Mudar Valor Variável: [code, name] in the order of the game's list ("mostrar avançado" on); decoded in lote D.
  var OPS_LISTA = [[0, 'Atribuir'], [1, 'Somar'], [2, 'Subtrair'], [3, 'Multiplicar'], [4, 'Dividir'], [5, 'Potência'],
    [6, 'Módulo'], [40, 'Configurar mínimo'], [41, 'Configurar máximo'], [50, 'Aleatório com limite superior'],
    [60, 'Valor absoluto'], [100, 'Bitwise AND'], [101, 'Bitwise OR'], [102, 'Bitwise XOR'], [103, 'Bitwise NOT'],
    [104, 'Deslocamento à esquerda (<<)'], [105, 'Deslocamento à direita (>>)'], [110, 'Bit count'], [115, 'Get Bit'],
    [116, 'Set Bit'], [117, 'Clear Bit'], [118, 'Toggle Bit'], [111, 'Next Low Bit (Inclusive)'], [112, 'Next High Bit (Inclusive)'],
    [113, 'Previous Low Bit (Inclusive)'], [114, 'Previous High Bit (Inclusive)'], [119, 'Next Low Bit (Exclusive)'],
    [120, 'Next High Bit (Exclusive)'], [121, 'Previous Low Bit (Exclusive)'], [122, 'Previous High Bit (Exclusive)']];
  var OPS = {}; OPS_LISTA.forEach(function (x) { OPS[x[0]] = x[1]; });
  // Pontos de Saúde keeps its style in two options that must agree: [6] and [9].
  var HP_ESTILO_VISUAL = { 0: 10, 1: 12, 2: 13, 3: 11 };
  // Neighbourhood grid (Vizinhança): 21×21 tiles (−10…+10) numbered in a square spiral from the centre; tile N is
  // bit N % 32 of options[start + N / 32] (lote E, 2026-12-20).
  var ESPIRAL = (function () {
    var x = 0, y = 0, out = [[0, 0]], passo = 1, dirs = [[1, 0], [0, -1], [-1, 0], [0, 1]], k = 0;
    while (out.length < 441) {
      for (var r = 0; r < 2; r++) { var d = dirs[k % 4]; for (var s = 0; s < passo; s++) { x += d[0]; y += d[1]; out.push([x, y]); } k++; }
      passo++;
    }
    return out.slice(0, 441);
  })(), IDX_ESPIRAL = {};
  ESPIRAL.forEach(function (p, i) { IDX_ESPIRAL[p[0] + ',' + p[1]] = i; });
  function pisoLigado(o, ini, k) { return ((o[ini + (k >> 5)] || 0) >> (k & 31)) & 1; }
  function nomePiso(p) { return p[0] || p[1] ? '(' + (p[0] > 0 ? '+' : '') + p[0] + ', ' + (p[1] > 0 ? '+' : '') + p[1] + ')' : 'centro'; }
  var CMP = { 0: 'menor que', 1: 'igual a', 2: 'maior que', 3: 'menor ou igual a', 4: 'diferente de', 5: 'maior ou igual a' };
  var FONTE_MOBI = { 0: 'mobi acionador', 100: 'mobis escolhidos', 200: 'mobis do seletor', 201: 'mobis do sinal' };
  // 100 is on every bot box of the exports (the bot named in the box); 102 = "Usar o mascote indicado pelo nome",
  // seen in the Mascote anda window. 101 (Habbo matches, by name?) and 900 (movement extras) stay as codes: not verified.
  var FONTE_USU = { 0: 'usuário acionador', 100: 'o bot indicado pelo nome', 102: 'o mascote indicado pelo nome',
    200: 'usuários do seletor', 201: 'usuários do sinal' };
  var VARS_INTERNAS = { '-100': '@id', '-101': '@class_id', '-110': '@state', '-120': '@position.x',
    '-121': '@position.y', '-122': '@rotation', '-123': '@altitude', '-129': '@type',
    '-1003': '@current_time.minute_of_hour', '-1004': '@current_time.hour_of_day', '-1007': '@current_time.day_of_year' };
  var SUB_TEMPO = { 1: 'Milissegundos', 2: 'Segundo', 3: 'Minuto', 4: 'Hora', 5: 'Dia da semana', 6: 'Dia do mês',
    7: 'Dia do ano', 8: 'Semana do ano', 9: 'Mês do ano', 10: 'Ano', 20: 'Milissegundo (av.)', 21: 'Segundo (av.)',
    22: 'Minuto (av.)', 23: 'Hora (av.)', 24: 'Dia (av.)', 25: 'Semana (av.)', 26: 'Mês (av.)' };
  var CATS = ['Ativador', 'Efeito', 'Condição', 'Seletor', 'Extra', 'Variável', 'Outros'];
  // BC letter and number blocks. The number block shows its state (0–9, the furni's @state); each letter is a class
  // of its own. Only the letters seen in real exports or in the game cache: a class name is never guessed.
  var LETRAS_BC = 'abcdefjklpqrstxy'.split('');
  // BC recolour palette: the server refuses colours outside it. These are the ones proven in the user's exports.
  var PALETA_BC = [['FFFFFF', 'Branco'], ['525252', 'Cinza'], ['FF3600', 'Vermelho'], ['FF9900', 'Laranja'], ['FFD837', 'Amarelo'],
    ['AD8100', 'Mostarda'], ['52DA50', 'Verde claro'], ['00BA00', 'Verde'], ['00AA00', 'Verde médio'], ['005900', 'Verde escuro'],
    ['0D380C', 'Verde musgo'], ['A1E8FD', 'Azul claro'], ['004059', 'Azul petróleo'], ['0085FF', 'Azul'], ['0074FF', 'Azul royal'],
    ['DE00D7', 'Magenta'], ['FF99BC', 'Rosa']];

  var $ = function (id) { return document.getElementById(id); };
  var tela = $('tela'), ctx = tela.getContext('2d');
  var EMB = window.VW_EMBUTIDO || null;

  var E = {
    sprites: {}, wired: {}, imgs: {}, tintas: {},
    pacote: null, itens: [], porId: {}, pilhas: {}, wiredPorId: {}, varNome: {}, marcas: [], marcaPorId: {},
    nomes: {}, desl: { x: 1, y: 1 },
    cam: { x: 0, y: 0, z: 1 }, espaco: 1, fx: 1, fy: 1, area: 5, rotulos: true, coords: true, chao: true, soMarcados: false,
    sel: null, hover: null, ligados: null, achados: null, foco: null, passo: -1, feitos: {},
    editando: false, ferramenta: null, alvo: null, escolhendo: false, movendo: null, tecla: null, historico: [], cat: 'Ativador',
    desenhados: [], sujo: true,
    // furni from the site's picture service: requests on the way ('c') or refused ('x'), names, and the furni menu
    pedidos: Object.create(null), promessas: Object.create(null), nomeMobi: Object.create(null), chegaram: [], tChegou: null,
    aba: 'wired', catM: null, catEstado: null, mSel: null, mMax: 60, mBc: false, rotFer: null
  };

  /* ---------- loading ---------- */
  function carregarJSON(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ': ' + r.status); return r.json(); });
  }

  function iniciar() {
    mostrarRascunho();
    if (EMB) {
      E.sprites = semProto(EMB.sprites); E.wired = semProto(EMB.wired);
      if (!abrirDoLink() && EMB.pacote) {
        try { abrirPacote(EMB.pacote); } catch (e) { aviso('Esta vista não abriu: ' + (e.nosso ? e.message : 'o conteúdo não tem o formato de um preset') + '.'); }
      }
      return;
    }
    Promise.all([carregarJSON('dados/sprites.json'), carregarJSON('dados/wired.json')]).then(function (r) {
      E.sprites = semProto(r[0]); E.wired = semProto(r[1]);
      if (abrirDoLink()) return;
      var p = new URLSearchParams(location.search).get('p');
      if (!p) return;
      var u = urlLocal(p);
      if (!u) { aviso('O "?p=" só abre um arquivo .json deste mesmo site.'); return; }
      fetch(u).then(function (r) { if (!r.ok) throw new Error('erro ' + r.status); return r.text(); })
        .then(function (t) { abrirPacote(lerJSON(t)); })
        .catch(function (e) { aviso('Não consegui abrir ' + p + ': ' + e.message + '.'); });
    }).catch(function (e) { aviso('Faltam os dados do visualizador (' + e.message + ').'); });
  }

  function aviso(txt) {   // a message over the stage; the start screen stays usable under it
    $('toast-txt').textContent = txt; $('toast').hidden = false;
    if (!E.pacote) $('vazio').classList.remove('escondido');
  }

  function lerArquivo(arq) {
    if (arq.size > LIM.bytes) {
      aviso('Esse arquivo é grande demais (' + (arq.size / 1048576).toFixed(1).replace('.', ',') + ' MB): o limite é ' + LIM.bytes / 1048576 + ' MB.');
      return;
    }
    var fr = new FileReader();
    fr.onload = function () {
      var dados;
      try { dados = lerJSON(fr.result); }
      catch (e) { aviso(e.nosso ? 'Esse arquivo não abriu: ' + e.message + '.' : 'Esse arquivo não é um JSON válido: ' + e.message); return; }
      try { abrirPacote(dados, arq.name.replace(/\.json$/i, '').replace(/\.pacote$/i, '').slice(0, LIM.nome)); }
      catch (e) { aviso('Esse arquivo não abriu: ' + (e.nosso ? e.message : 'o conteúdo não tem o formato de um preset') + '.'); }
    };
    fr.readAsText(arq);
  }

  /* ---------- what comes from outside ---------- */
  // A preset, a package, a share link and the draft are text that someone else may have written. All of it passes
  // here before a single value is drawn or written into the page: a value of the wrong kind is refused, so no field
  // can carry HTML into the panel, hang the tab with absurd sizes or reach an object's prototype.
  var LIM = { bytes: 20 * 1024 * 1024, furni: 20000, lista: 5000, opcoes: 2000, texto: 10000, nome: 200, coord: 199 };
  var CLS_API = 'wf_xtra_var_web_api';   // its settings may hold the room's API keys: never shown, never put in a link
  var ID_MAX = Number.MAX_SAFE_INTEGER;

  function tem(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function ehObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function semProto(o) { return Object.assign(Object.create(null), o || {}); }   // a table looked up by names that come from files
  function recusar(onde, espera) { var e = new Error('valor inválido em ' + onde + ' (esperava ' + espera + ')'); e.nosso = true; throw e; }
  function lerJSON(txt) {   // JSON.parse that refuses the one key able to swap an object's prototype
    return JSON.parse(txt, function (k, v) { if (k === '__proto__') recusar('"__proto__"', 'outro nome de campo'); return v; });
  }
  function vInt(v, onde, min, max) { if (!Number.isSafeInteger(v) || v < min || v > max) recusar(onde, 'um número inteiro de ' + min + ' a ' + max); }
  function vNum(v, onde, min, max) { if (typeof v !== 'number' || !isFinite(v) || v < min || v > max) recusar(onde, 'um número de ' + min + ' a ' + max); }
  function vTxt(v, onde, max) { if (typeof v !== 'string' || v.length > max) recusar(onde, 'um texto de até ' + max + ' caracteres'); }
  function vObj(v, onde) { if (!ehObj(v)) recusar(onde, 'um objeto'); }
  function vId(v, onde) { if (!Number.isSafeInteger(v)) recusar(onde, 'um número inteiro'); }
  function vLista(v, onde, max, cada) {
    if (!Array.isArray(v) || v.length > max) recusar(onde, 'uma lista de até ' + max + ' itens');
    for (var i = 0; i < v.length; i++) cada(v[i], onde + '[' + i + ']');
  }
  function vVar(v, onde) {   // a variable id: digits (negative for the game's own), "n" for none, "s<n>-<furni>" for a shared one
    if (typeof v === 'number') { vId(v, onde); return; }
    if (typeof v !== 'string' || !/^(-?\d{1,20}|n|s\d{1,12}-\d{1,12})?$/.test(v)) recusar(onde, 'o código de uma variável');
  }

  function validar(pac) {
    vObj(pac, 'o arquivo');
    if (pac.titulo != null) vTxt(pac.titulo, 'titulo', LIM.nome);
    if (pac.descricao != null) vTxt(pac.descricao, 'descricao', LIM.texto);
    if (pac.deslocamento != null) {
      vObj(pac.deslocamento, 'deslocamento');
      vInt(pac.deslocamento.x, 'deslocamento.x', -1000, 1000); vInt(pac.deslocamento.y, 'deslocamento.y', -1000, 1000);
    }
    if (pac.area != null) { vObj(pac.area, 'area'); vInt(pac.area.w, 'area.w', 1, LIM.coord + 1); vInt(pac.area.h, 'area.h', 1, LIM.coord + 1); }
    var pr = pac.preset;
    vObj(pr, 'preset'); vObj(pr.wired, 'preset.wired');
    var ids = new Set();
    vLista(pr.furni, 'furni', LIM.furni, function (f, o) {
      vObj(f, o); vId(f.id, o + '.id');
      if (ids.has(f.id)) recusar(o + '.id', 'um id que não se repete');
      ids.add(f.id);
      if (typeof f.className !== 'string' || !/^[\w*.\-]{1,80}$/.test(f.className) || f.className in Object.prototype) recusar(o + '.className', 'o nome de um mobi');
      if (f.name != null) vTxt(f.name, o + '.name', LIM.nome);
      vObj(f.location, o + '.location');
      vInt(f.location.x, o + '.location.x', 0, LIM.coord); vInt(f.location.y, o + '.location.y', 0, LIM.coord);
      vNum(f.location.z, o + '.location.z', -1000, 10000);
      if (f.rotation == null) f.rotation = 0;
      vInt(f.rotation, o + '.rotation', 0, 7);
      if (f.state != null && typeof f.state !== 'number') vTxt(f.state, o + '.state', 40);
    });
    ['triggers', 'conditions', 'effects', 'addons', 'selectors', 'variables'].forEach(function (k) {
      if (pr.wired[k] == null) return;
      vLista(pr.wired[k], 'wired.' + k, LIM.furni, function (e, o) {
        vObj(e, o); vId(e.wiredId, o + '.wiredId');
        ['options', 'items', 'secondItems', 'furniSources', 'userSources'].forEach(function (c) {
          if (e[c] == null) e[c] = [];
          vLista(e[c], o + '.' + c, c === 'options' ? LIM.opcoes : LIM.lista, vId);
        });
        if (e.config == null) e.config = '';
        vTxt(e.config, o + '.config', LIM.texto);
        if (e.variableIds == null) e.variableIds = [];
        vLista(e.variableIds, o + '.variableIds', 100, vVar);
        if (e.variableId != null) vVar(e.variableId, o + '.variableId');
        if (e.delay != null) vInt(e.delay, o + '.delay', -100000, 100000);   // a real export holds a negative one
        if (e.quantifier != null) vId(e.quantifier, o + '.quantifier');
        ['filter', 'inverse'].forEach(function (c) { if (e[c] != null && typeof e[c] !== 'boolean') recusar(o + '.' + c, 'verdadeiro ou falso'); });
      });
    });
    if (pr.wired.variables_map != null) {
      var vm = pr.wired.variables_map, nomes = ehObj(vm) ? Object.keys(vm) : null;
      if (!nomes || nomes.length > LIM.furni) recusar('wired.variables_map', 'os nomes das variáveis');
      nomes.forEach(function (n) {
        if (n.length > LIM.nome) recusar('wired.variables_map', 'nomes de até ' + LIM.nome + ' caracteres');
        vVar(vm[n], 'wired.variables_map["' + n.slice(0, 30) + '"]');
      });
    }
    if (pr.recolorables != null) vLista(pr.recolorables, 'recolorables', LIM.furni, function (r, o) {
      vObj(r, o); vId(r.furniId, o + '.furniId');
      ['red', 'green', 'blue'].forEach(function (c) {
        var t = typeof r[c], n = t === 'number' || (t === 'string' && r[c].trim() !== '') ? Number(r[c]) : NaN;
        if (!(n >= 0 && n <= 255)) recusar(o + '.' + c, 'um número de 0 a 255');
      });
    });
    if (pr.bindings != null) vLista(pr.bindings, 'bindings', 100000, vObj);
    if (pac.nomes != null) {
      vObj(pac.nomes, 'nomes');
      Object.keys(pac.nomes).forEach(function (k) {
        if (!/^\d{1,3},\d{1,3}$/.test(k)) recusar('nomes', 'pisos no formato "x,y"');
        vTxt(pac.nomes[k], 'nomes["' + k + '"]', LIM.nome);
      });
    }
    if (pac.notas != null) {
      vObj(pac.notas, 'notas');
      Object.keys(pac.notas).forEach(function (k) {
        if (!/^-?\d{1,16}$/.test(k)) recusar('notas', 'o id de um mobi');
        vTxt(pac.notas[k], 'notas[' + k + ']', LIM.texto);
      });
    }
    if (pac.marcas != null) vLista(pac.marcas, 'marcas', LIM.lista, function (m, o) {
      vObj(m, o);
      if (m.id != null) vId(m.id, o + '.id');
      if (m.pos != null) vTxt(m.pos, o + '.pos', 40);
      if (m.n != null) vInt(m.n, o + '.n', 1, 100000);
      if (m.tipo != null && !(typeof m.tipo === 'string' && tem(CORES, m.tipo))) recusar(o + '.tipo', 'mao, conferir, info ou ok');
      if (m.texto != null) vTxt(m.texto, o + '.texto', LIM.texto);
    });
    if (pac.passos != null) vLista(pac.passos, 'passos', 500, function (p, o) {
      vObj(p, o);
      if (p.titulo != null) vTxt(p.titulo, o + '.titulo', LIM.nome);
      if (p.texto != null) vTxt(p.texto, o + '.texto', LIM.texto);
      if (p.ids != null) vLista(p.ids, o + '.ids', LIM.lista, vId);
      if (p.marcas != null) vLista(p.marcas, o + '.marcas', LIM.lista, vId);
      if (p.pisos != null) vLista(p.pisos, o + '.pisos', LIM.lista, function (s, oo) { vTxt(s, oo, 40); });
    });
    return pac;
  }

  function lerFeitos(titulo) {   // the "feito" ticks of a guide, kept in this browser under its title
    var f = Object.create(null);
    try {
      var g = JSON.parse(localStorage.getItem('vw:feitos:' + (titulo || '')) || 'null');
      if (ehObj(g)) Object.keys(g).forEach(function (k) { if (/^\d{1,6}$/.test(k) && g[k]) f[k] = true; });
    } catch (e) { /* no storage, or not ours */ }
    return f;
  }

  function urlLocal(p) {   // "?p=" opens only a .json of this same site, never an address somebody else chose
    try { var u = new URL(p, location.href); return u.origin === location.origin && /\.json$/i.test(u.pathname) ? u.href : null; }
    catch (e) { return null; }
  }

  // An :ep export of a room with the Web API box holds the room's two API keys in plain text, in the box's settings:
  // "<read key><tab><write key>" (confirmed in an export, 2026-12-21). They are dropped the moment a file is read, so
  // they never reach the draft, the undo history, a link or a download. Only "there was one" is kept, for the panel.
  function tirarChaves(pac) {
    var api = Object.create(null), tinha = Object.create(null), n = 0;
    pac.preset.furni.forEach(function (f) { if (f.className === CLS_API) api[f.id] = true; });
    Object.keys(pac.preset.wired).forEach(function (k) {   // every list, also one this viewer does not know
      if (!Array.isArray(pac.preset.wired[k])) return;
      pac.preset.wired[k].forEach(function (e) {
        if (!ehObj(e) || !api[e.wiredId] || !e.config) return;
        var p = String(e.config).split('\t');
        tinha[e.wiredId] = [!!p[0], !!p[1]];
        e.config = ''; n++;
      });
    });
    E.apiTinha = tinha;
    return n;
  }

  function semSegredos(pac) {   // a copy fit to leave the page (link, package, preset): the Web API box goes without its settings
    var c = JSON.parse(JSON.stringify(pac)), api = Object.create(null), n = 0;
    c.preset.furni.forEach(function (f) { if (f.className === CLS_API) api[f.id] = true; });
    Object.keys(c.preset.wired).forEach(function (k) {
      if (!Array.isArray(c.preset.wired[k])) return;
      c.preset.wired[k].forEach(function (e) { if (ehObj(e) && api[e.wiredId] && e.config) { e.config = ''; n++; } });
    });
    return { pac: c, tirados: n };
  }

  function presetVazio() {
    return { recolorables: [], wired: { triggers: [], conditions: [], effects: [], addons: [], selectors: [], variables: [], variables_map: {} },
             bindings: [], furni: [] };
  }

  function abrirPacote(dados, nomeArquivo) {
    var pac, cru = false;
    if (ehObj(dados) && dados.formato && dados.preset) pac = dados;
    else if (ehObj(dados) && dados.furni && dados.wired) { cru = true; pac = { formato: 'visualizador-wired/1', titulo: nomeArquivo || 'Preset', preset: dados }; }
    else { aviso('Não reconheci esse arquivo: espero um preset do G-Presets ou um pacote do visualizador.'); return; }
    validar(pac);   // throws on anything out of the rules, before a single value is used
    if (cru) {      // a plain preset: when it starts at 0,0 its corner is shown as y1:x1
      var zero = pac.preset.furni.some(function (f) { return f.location.x === 0 || f.location.y === 0; });
      pac.deslocamento = zero ? { x: 1, y: 1 } : { x: 0, y: 0 };
    }
    ['triggers', 'conditions', 'effects', 'addons', 'selectors', 'variables'].forEach(function (k) { pac.preset.wired[k] = pac.preset.wired[k] || []; });
    pac.preset.wired.variables_map = pac.preset.wired.variables_map || {};
    pac.preset.bindings = pac.preset.bindings || []; pac.preset.recolorables = pac.preset.recolorables || [];
    pac.nomes = pac.nomes || {}; pac.marcas = pac.marcas || []; pac.notas = pac.notas || {};
    var chaves = tirarChaves(pac);
    E.pacote = pac;
    E.desl = pac.deslocamento || { x: 1, y: 1 };
    $('op-ox').value = E.desl.x; $('op-oy').value = E.desl.y;
    E.feitos = lerFeitos(pac.titulo);
    E.historico = [];
    document.body.classList.add('aberto');   // shows the panel and the tools that need something open
    $('vazio').classList.add('escondido'); $('toast').hidden = true;
    redimensionar();                         // the panel just took its share of the width
    montar();
    E.sel = null; E.passo = (pac.passos && pac.passos.length) ? 0 : -1;
    painel();
    if (E.passo >= 0) irPasso(0); else ajustar();
    if (chaves) aviso('Este arquivo guardava as chaves da API do quarto, na caixa Web API. Elas foram apagadas da cópia aberta aqui, mas o arquivo original continua com elas: não compartilhe esse arquivo.');
  }

  function novoProjeto() {
    abrirPacote({ formato: 'visualizador-wired/1', titulo: 'Novo stack', descricao: '', preset: presetVazio(),
                  deslocamento: { x: 1, y: 1 }, area: { w: 8, h: 8 }, nomes: {}, marcas: [], notas: {} });
    editar(true);
  }

  function fechar() {   // back to the start screen; a project being built by hand stays in the browser as the draft
    if (!E.pacote) return;
    if (E.editando) editar(false);
    E.pacote = null; E.apiTinha = null;
    E.itens = []; E.porId = Object.create(null); E.pilhas = Object.create(null); E.wiredPorId = Object.create(null); E.varNome = Object.create(null); E.marcas = []; E.marcaPorId = Object.create(null); E.nomes = {};
    E.sel = null; E.hover = null; E.ligados = null; E.achados = null; E.foco = null; E.passo = -1; E.feitos = {}; E.historico = [];
    listaAchados = []; posAchado = -1; $('busca').value = ''; $('busca-n').textContent = '';
    ['menu-link', 'menu-exportar', 'dica', 'toast'].forEach(function (id) { $(id).hidden = true; });
    document.body.classList.remove('aberto');
    $('titulo').textContent = ''; document.title = 'Visualizador de Wired';
    // the address no longer names what is on screen: a reload must stay on the start screen
    if (location.search || location.hash) { try { history.replaceState(null, '', baseDoLink()); } catch (e) { /* file:// */ } }
    mostrarRascunho();
    $('vazio').classList.remove('escondido');
    redimensionar();
  }

  /* ---------- model ---------- */
  function montar() {
    var pr = E.pacote.preset, w = pr.wired;
    var selId = E.sel ? E.sel.id : null;
    E.itens = []; E.porId = Object.create(null); E.pilhas = Object.create(null); E.wiredPorId = Object.create(null); E.varNome = Object.create(null);
    var vm = w.variables_map || {};
    Object.keys(vm).forEach(function (n) { E.varNome[String(vm[n])] = n; });
    Object.keys(TIPOS).forEach(function (k) {
      (w[k] || []).forEach(function (e) { E.wiredPorId[e.wiredId] = { tipo: k, e: e }; });
    });
    var cores = Object.create(null);
    (pr.recolorables || []).forEach(function (r) {
      cores[r.furniId] = 'rgb(' + [r.red, r.green, r.blue].map(function (n) { n = Math.round(+n); return n >= 0 && n <= 255 ? n : 0; }).join(',') + ')';
    });
    pr.furni.forEach(function (f) {
      var sp = spriteDe(f.className);
      var dims = sp && sp.dims ? sp.dims : dimsCatalogo(f.className) || [1, 1, 0.5];
      var r = f.rotation || 0, dx = dims[0], dy = dims[1];
      if (r === 0 || r === 4) { var t = dx; dx = dy; dy = t; }
      var it = { id: f.id, f: f, cls: f.className, x: f.location.x, y: f.location.y, z: +f.location.z || 0, rot: r,
                 estado: f.state, dx: dx, dy: dy, plano: dims[2] === 0, cor: cores[f.id] || null, glifo: glifoDe(f.className, f.state),
                 w: E.wiredPorId[f.id] || null };
      E.itens.push(it); E.porId[it.id] = it;
      var k = it.x + ',' + it.y;
      (E.pilhas[k] = E.pilhas[k] || []).push(it);
    });
    Object.keys(E.pilhas).forEach(function (k) {
      var p = E.pilhas[k];
      p.sort(function (a, b) { return a.z - b.z || a.id - b.id; });
      p.forEach(function (it, i) { it.n = i + 1; it.total = p.length; });
    });
    E.nomes = E.pacote.nomes || {};
    E.marcas = []; E.marcaPorId = Object.create(null);
    (E.pacote.marcas || []).forEach(function (m, i) {
      var it = m.id != null ? E.porId[m.id] : porPosicao(m.pos);
      if (!it) return;
      var mm = { n: m.n || i + 1, tipo: tem(CORES, m.tipo) ? m.tipo : 'info', texto: m.texto || '', it: it };
      E.marcas.push(mm); E.marcaPorId[it.id] = mm;
    });
    E.marcas.sort(function (a, b) { return a.n - b.n; });
    ordenar();
    E.sel = selId != null ? E.porId[selId] || null : null;
    E.ligados = ligadosDe(E.sel);
    buscarImagens();
    E.sujo = true;
  }

  function spriteDe(cls) { return E.sprites[cls] || E.sprites[cls.split('*')[0]]; }   // "one_way_door*4" = colour 4

  function porPosicao(pos) {   // "y2:x5#3" in room coordinates, box 3 from the bottom
    var m = /y(-?\d+)\s*:\s*x(-?\d+)(?:#(\d+))?/.exec(pos || '');
    if (!m) return null;
    var p = E.pilhas[(+m[2] - E.desl.x) + ',' + (+m[1] - E.desl.y)];
    return p ? p[(m[3] ? +m[3] : 1) - 1] || null : null;
  }

  function ordenar() {
    // Drawing order as one fixed key, so the sort stays consistent: flat furni lying on the floor first (they never cover
    // anything), then by the front-most tile, height and id. The old rule "flat before non-flat at the same height,
    // anywhere" made a loop with the tile order and shuffled stacks (user, 2026-12-21: boxes 9-12 of y1:x1 drawn
    // before boxes 1-8, so a glass top showed in the middle of the stack).
    function chave(it) {
      return [it.plano && it.z < 0.01 ? 0 : 1, it.x + it.y + (it.plano ? 0 : it.dx - 1 + it.dy - 1),
              Math.round(it.z * 100), it.plano ? 0 : 1, it.id];
    }
    E.itens.forEach(function (it) { it.ordem = chave(it); });
    E.itens.sort(function (a, b) {
      for (var i = 0; i < a.ordem.length; i++) if (a.ordem[i] !== b.ordem[i]) return a.ordem[i] - b.ordem[i];
      return 0;
    });
  }

  function onde(it) { return 'y' + (it.y + E.desl.y) + ':x' + (it.x + E.desl.x); }
  function nomeCls(cls) {
    var w = E.wired[cls]; if (w) return w.pt;
    var m = /^bc_alpha1_([a-z0-9]+)_recolorable$/.exec(cls);
    if (m) return m[1] === 'num' ? 'Bloco BC · número' : 'Bloco BC · letra ' + m[1].toUpperCase();
    return nomeMobi(cls) || cls;
  }
  function glifoDe(cls, estado) {   // the character a BC letter or number block shows, or null
    var m = /^bc_alpha1_([a-z0-9]+)_recolorable$/.exec(cls); if (!m) return null;
    return m[1] === 'num' ? String(estado == null || estado === '' ? 0 : +estado) : m[1].toUpperCase();
  }
  function nomeIt(it) { return it.cls === 'bc_alpha1_num_recolorable' ? 'Bloco BC · número ' + it.glifo : nomeCls(it.cls); }
  function corTexto(cor) {          // black or white, whichever reads better on the block's colour
    var m = /rgb\((\d+),(\d+),(\d+)\)/.exec(cor || ''); if (!m) return '#fff';
    return (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) > 150 ? '#111' : '#fff';
  }
  function nomePilha(it) { return E.nomes[it.x + ',' + it.y] || ''; }

  /* ---------- pictures ---------- */
  function escolherSprite(it) { return spriteDir(it.cls, it.rot, it.estado); }

  function spriteDir(cls, rot, estado) {
    var sp = spriteDe(cls);
    if (!sp || !sp.dirs) return null;
    var ds = Object.keys(sp.dirs).map(Number);
    var d = ds.indexOf(rot) >= 0 ? rot : ds.slice().sort(function (a, b) { return dist(a, rot) - dist(b, rot) || a - b; })[0];
    var est = sp.dirs[String(d)];
    var s = estado != null && est[String(+estado)] ? String(+estado) : Object.keys(est).sort(function (a, b) { return a - b; })[0];
    return est[s];
  }
  function dist(a, b) { var d = Math.abs(a - b) % 8; return Math.min(d, 8 - d); }

  function srcDe(img) { return /^data:|^https?:/.test(img) ? img : 'dados/' + img; }

  function imagem(src) {
    var c = E.imgs[src];
    if (c) return c;
    c = E.imgs[src] = { ok: false, img: new Image(), mask: null };
    c.img.onload = function () {
      c.ok = true;
      try {
        var cv = document.createElement('canvas'); cv.width = c.img.width; cv.height = c.img.height;
        var g = cv.getContext('2d'); g.drawImage(c.img, 0, 0);
        var d = g.getImageData(0, 0, cv.width, cv.height).data, m = new Uint8Array(cv.width * cv.height);
        for (var i = 0; i < m.length; i++) m[i] = d[i * 4 + 3];
        c.mask = m;
      } catch (e) { c.mask = null; }
      E.sujo = true;
    };
    c.img.src = src;
    return c;
  }

  function tinta(src, img, cor, modo) {
    var k = src + '|' + cor + '|' + modo, t = E.tintas[k];
    if (t) return t;
    var cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    var g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    if (modo === 'mult') { g.globalCompositeOperation = 'multiply'; g.fillStyle = cor; g.fillRect(0, 0, cv.width, cv.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0); }
    else { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = modo; g.fillStyle = cor; g.fillRect(0, 0, cv.width, cv.height); }
    return (E.tintas[k] = cv);
  }

  /* ---------- drawing ---------- */
  function mundo(x, y, z) {
    var X = x * E.espaco * E.fx, Y = y * E.espaco * E.fy;
    return [(X - Y) * MEIO_W, (X + Y) * MEIO_H - z * Z_PX];
  }

  function redimensionar() {
    var r = tela.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    tela.width = Math.max(1, Math.round(r.width * dpr)); tela.height = Math.max(1, Math.round(r.height * dpr));
    E.sujo = true;
  }

  function aplicarCamera() {
    var dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr * E.cam.z, 0, 0, dpr * E.cam.z, tela.width / 2 - E.cam.x * dpr * E.cam.z, tela.height / 2 - E.cam.y * dpr * E.cam.z);
  }

  function limites() {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    E.itens.forEach(function (it) { x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y); x1 = Math.max(x1, it.x + it.dx - 1); y1 = Math.max(y1, it.y + it.dy - 1); });
    if (E.pacote && E.pacote.area) {   // a hand-built project always shows its working area
      x0 = Math.min(x0, 0); y0 = Math.min(y0, 0); x1 = Math.max(x1, E.pacote.area.w - 1); y1 = Math.max(y1, E.pacote.area.h - 1);
    }
    if (x0 === Infinity) return null;
    if (E.editando) { x0 = Math.min(x0, 0); y0 = Math.min(y0, 0); x1 += 2; y1 += 2; }   // room to build next to what is there
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  function desenhar() {
    E.sujo = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, tela.width, tela.height);
    if (!E.pacote) return;
    aplicarCamera();
    ctx.imageSmoothingEnabled = E.cam.z < 1;
    var L = limites();
    if (L && (E.chao || E.editando)) desenharChao(L);
    E.desenhados = [];
    var esc = E.foco, rs = E.sel ? retangulo(E.sel) : null, viuSel = false;
    var movido = E.editando && E.movendo != null ? E.porId[E.movendo] : null;   // picked up with Alt + click
    var fantasma = E.editando && E.alvo && (E.ferramenta || movido) ? fantasmaDe(movido) : null;
    E.itens.forEach(function (it) {
      var p = mundo(it.x, it.y, it.z), sp = escolherSprite(it);
      var apagado = esc && !esc.has(it.id);
      // x-ray: what stands in front of the selected box and covers it is drawn see-through
      var frente = false;
      if (rs && viuSel && it.x + it.y > E.sel.x + E.sel.y) {
        var r = retangulo(it);
        frente = r[0] < rs[0] + rs[2] && rs[0] < r[0] + r[2] && r[1] < rs[1] + rs[3] && rs[1] < r[1] + r[3];
      }
      if (it === E.sel) viuSel = true;
      // hidden area: the other stacks around the selected box are not drawn (and can't be clicked) while it is
      // selected; the furni it picks stay (user, 2026-12-21, in place of the see-through layers)
      if (naArea(it.x, it.y) && !(E.ligados && E.ligados.has(it.id))) return;
      ctx.globalAlpha = it === movido ? 0.3 : apagado ? 0.18 : frente ? 0.22 : 1;
      if (sp) {
        var src = srcDe(sp.img), c = imagem(src);
        if (c.ok) {
          var img = c.img, x = p[0] + sp.ox, y = p[1] + sp.oy;
          if (it.cor) img = tinta(src, c.img, it.cor, 'mult');
          if (it === E.sel) {     // outline: the silhouette in the highlight colour, nudged around the picture
            var sil = tinta(src, c.img, COR_LIGADO, 1), o = 2 / Math.max(E.cam.z, 0.5);
            [[-o, 0], [o, 0], [0, -o], [0, o]].forEach(function (d) { ctx.drawImage(sil, x + d[0], y + d[1]); });
          }
          ctx.drawImage(img, x, y);
          var dest = destaque(it);
          if (dest && !apagado) { ctx.drawImage(tinta(src, c.img, dest[0], dest[1]), x, y); }
          E.desenhados.push({ it: it, x: x, y: y, w: sp.w, h: sp.h, c: c });
        }
      } else {
        caixaFalsa(it, p, apagado);
      }
    });
    ctx.globalAlpha = 1;
    if (fantasma) desenharFantasma(fantasma);
    if (E.sel && E.ligados) desenharLigacoes();
    if (L && E.coords && (E.chao || E.editando)) desenharCoords(L);
    desenharMarcas();
    if (E.rotulos) desenharNomes();
  }

  function naArea(x, y) {   // a tile of the hidden area×area square around the selected box (E.area 0 = off); its own tile stays
    var meia = E.sel && E.area ? (E.area - 1) / 2 : -1;
    return meia >= 0 && (x !== E.sel.x || y !== E.sel.y) && Math.abs(x - E.sel.x) <= meia && Math.abs(y - E.sel.y) <= meia;
  }

  function retangulo(it) {
    var p = mundo(it.x, it.y, it.z), sp = escolherSprite(it);
    return sp ? [p[0] + sp.ox, p[1] + sp.oy, sp.w, sp.h] : [p[0] - MEIO_W, p[1] - MEIO_H - 14, 2 * MEIO_W, 2 * MEIO_H + 14];
  }

  function destaque(it) {
    // Ctrl or Alt held in the editor: the furni under the mouse shows what the click would do
    if (E.hover === it && E.editando && E.tecla && !E.escolhendo && E.movendo == null) return E.tecla === 'ctrl' ? [CORES.mao, 0.5] : [COR_LIGADO, 0.4];
    if (E.sel === it) return [COR_SEL, 0.25];
    if (E.ligados && E.ligados.has(it.id)) return [COR_LIGADO, 0.55];
    if (E.achados && E.achados.has(it.id)) return [COR_BUSCA, 0.5];
    var m = E.marcaPorId[it.id];
    if (m && !E.feitos[m.n]) return [CORES[m.tipo] || CORES.info, 0.5];
    if (E.hover === it) return ['#ffffff', 0.2];
    return null;
  }

  function caixaFalsa(it, p, apagado) {   // furni without a picture (yet): a plain block over its whole footprint
    var h = 14, dx = it.dx || 1, dy = it.dy || 1;
    var c = function (a, b) { var q = mundo(it.x + a - 0.5, it.y + b - 0.5, it.z); return [q[0], q[1] - h]; };
    var t = c(0, 0), r = c(dx, 0), b = c(dx, dy), l = c(0, dy);   // the top face's corners: top, right, bottom, left
    var face = function (pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); ctx.fill(); };
    ctx.fillStyle = it.cor || (it.w ? '#5b6b85' : '#8a8f7a');
    face([t, r, b, l]);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    face([l, b, [b[0], b[1] + h], [l[0], l[1] + h]]);
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    face([r, b, [b[0], b[1] + h], [r[0], r[1] + h]]);
    var dest = destaque(it);
    if (dest && !apagado) {
      ctx.strokeStyle = dest[0]; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(t[0], t[1]); ctx.lineTo(r[0], r[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(l[0], l[1]); ctx.closePath(); ctx.stroke();
    }
    if (it.glifo != null) {
      var mx = (t[0] + b[0]) / 2, my = (t[1] + b[1]) / 2 + 6;
      ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var cor = corTexto(it.cor);
      ctx.lineWidth = 3; ctx.strokeStyle = cor === '#fff' ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.5)';
      ctx.strokeText(it.glifo, mx, my); ctx.fillStyle = cor; ctx.fillText(it.glifo, mx, my);
    }
    E.desenhados.push({ it: it, x: l[0], y: t[1], w: r[0] - l[0], h: b[1] + h - t[1], c: null });
  }

  function losango(x, y) {
    ctx.beginPath(); ctx.moveTo(x, y - MEIO_H); ctx.lineTo(x + MEIO_W, y); ctx.lineTo(x, y + MEIO_H); ctx.lineTo(x - MEIO_W, y); ctx.closePath();
  }

  function desenharChao(L) {
    var s = (E.espaco * Math.min(E.fx, E.fy)) > 1 ? 0.92 : 1;
    for (var y = L.y0; y <= L.y1 + 1; y++) for (var x = L.x0; x <= L.x1 + 1; x++) {   // the far row and column carry the coordinates
      if (x > L.x1 && y > L.y1) continue;   // their corner carries none
      var p = mundo(x, y, 0);
      ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(s, s);
      // the slab's two front faces first: the tiles in front, drawn later, cover them wherever the floor goes on
      ctx.fillStyle = '#3A3926';
      ctx.beginPath(); ctx.moveTo(-MEIO_W, 0); ctx.lineTo(0, MEIO_H); ctx.lineTo(0, MEIO_H + ESP_CHAO); ctx.lineTo(-MEIO_W, ESP_CHAO); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2C2B1C';
      ctx.beginPath(); ctx.moveTo(MEIO_W, 0); ctx.lineTo(0, MEIO_H); ctx.lineTo(0, MEIO_H + ESP_CHAO); ctx.lineTo(MEIO_W, ESP_CHAO); ctx.closePath(); ctx.fill();
      losango(0, 0);
      ctx.fillStyle = (x + y) % 2 ? '#56543A' : '#4D4B33';
      if (x === -E.desl.x + 1 && y === -E.desl.y + 1) ctx.fillStyle = '#2B7A73';
      if (E.alvo && E.editando && (E.ferramenta || E.movendo != null) && x === E.alvo.x && y === E.alvo.y) ctx.fillStyle = '#4F8F5E';
      ctx.fill();
      ctx.restore();
    }
  }

  function pilula(x, y, w, h) {   // the rounded plate behind a label on the stage
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, h / 3.2); else ctx.rect(x, y, w, h);
    ctx.fill();
  }

  function textoChao(txt, x, y, cor) {
    var p = mundo(x, y, 0), k = 1 / Math.max(E.cam.z, 0.7);
    ctx.font = '700 ' + (11 * k) + 'px Ubuntu, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var w = ctx.measureText(txt).width + 8 * k, h = 15 * k;
    ctx.fillStyle = 'rgba(15,14,29,.84)'; pilula(p[0] - w / 2, p[1] - h / 2, w, h);
    ctx.fillStyle = cor; ctx.fillText(txt, p[0], p[1] + 0.5);
  }

  function desenharCoords(L) {
    // on the two front edges of the floor, where no furni can hide them; every 5th one when they would crowd
    var px = passoDe(E.cam.z * E.espaco * E.fx), py = passoDe(E.cam.z * E.espaco * E.fy);
    if (px) for (var x = L.x0; x <= L.x1; x++) if ((x + E.desl.x) % px === 0) textoChao('x' + (x + E.desl.x), x, L.y1 + 1, '#d6e09a');
    if (py) for (var y = L.y0; y <= L.y1; y++) if ((y + E.desl.y) % py === 0) textoChao('y' + (y + E.desl.y), L.x1 + 1, y, '#9fe0d4');
  }
  function passoDe(k) { return k < 0.35 ? 0 : k < 0.7 ? 5 : 1; 
  }

  function centroDe(it) {
    var d = E.desenhados.find(function (q) { return q.it === it; });
    if (d) return [d.x + d.w / 2, d.y + d.h / 2];
    return mundo(it.x, it.y, it.z);
  }

  function desenharLigacoes() {
    var a = centroDe(E.sel);
    ctx.strokeStyle = COR_LIGADO; ctx.lineWidth = 2 / E.cam.z; ctx.setLineDash([6 / E.cam.z, 4 / E.cam.z]);
    E.ligados.forEach(function (id) {
      var it = E.porId[id]; if (!it || it === E.sel) return;
      var b = centroDe(it);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    });
    ctx.setLineDash([]);
  }

  function bolinha(x, y, txt, cor) {
    var r = 9 / Math.max(E.cam.z, 0.6);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = cor; ctx.fill();
    ctx.lineWidth = 1.5 / Math.max(E.cam.z, 0.6); ctx.strokeStyle = '#111'; ctx.stroke();
    ctx.fillStyle = cor === CORES.conferir ? '#222' : '#fff';
    ctx.font = '700 ' + (11 / Math.max(E.cam.z, 0.6)) + 'px Ubuntu, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, x, y + 0.5);
  }

  function desenharMarcas() {
    E.marcas.forEach(function (m) {
      if (E.feitos[m.n]) return;
      var d = E.desenhados.find(function (q) { return q.it === m.it; });
      if (!d) return;
      var p = mundo(m.it.x, m.it.y, m.it.z);
      var bx = d.x - 6 / E.cam.z, by = p[1] - 8;
      ctx.strokeStyle = CORES[m.tipo]; ctx.lineWidth = 1.5 / E.cam.z;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(d.x + 10, by); ctx.stroke();
      bolinha(bx, by, String(m.n), CORES[m.tipo] || CORES.info);
    });
  }

  function desenharNomes() {
    if (E.cam.z < 0.45) return;
    Object.keys(E.nomes).forEach(function (k) {
      var pilha = E.pilhas[k]; if (!pilha || !E.nomes[k] || naArea(pilha[0].x, pilha[0].y)) return;
      var topo = pilha[pilha.length - 1];
      var d = E.desenhados.find(function (q) { return q.it === topo; });
      var p = mundo(topo.x, topo.y, topo.z);
      var y = d ? d.y - 4 : p[1] - 30;
      var txt = E.nomes[k];
      ctx.font = '600 ' + (11 / Math.max(E.cam.z, 0.8)) + 'px Ubuntu, Segoe UI, sans-serif';
      var w = ctx.measureText(txt).width + 8 / Math.max(E.cam.z, 0.8), h = 15 / Math.max(E.cam.z, 0.8);
      ctx.globalAlpha = E.foco && !pilha.some(function (it) { return E.foco.has(it.id); }) ? 0.25 : 1;
      ctx.fillStyle = 'rgba(15,14,29,.88)'; pilula(p[0] - w / 2, y - h, w, h);
      ctx.fillStyle = '#e6e8ec'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, p[0], y - h / 2);
      ctx.globalAlpha = 1;
    });
  }

  function fantasmaDe(movido) {   // where the chosen tool, or the furni being moved, would land: on top of the target tile's pile
    var z = topo(E.alvo.x, E.alvo.y);
    if (!movido) {
      var r = rotacaoInicial(E.ferramenta), pg = pegada(E.ferramenta, r);
      return { cls: E.ferramenta, rot: r, x: E.alvo.x, y: E.alvo.y, z: alturaSob(E.alvo.x, E.alvo.y, pg[0], pg[1], null) };
    }
    if (movido.x === E.alvo.x && movido.y === E.alvo.y) z -= alturaDe({ className: movido.cls });   // its own tile: on top of what is left
    return { it: movido, cls: movido.cls, x: E.alvo.x, y: E.alvo.y, z: Math.max(0, z) };
  }

  function desenharFantasma(g) {
    var p = mundo(g.x, g.y, g.z), sp = g.it ? escolherSprite(g.it) : spriteDir(g.cls, g.rot, null);
    ctx.globalAlpha = 0.6;
    if (sp) {
      var src = srcDe(sp.img), c = imagem(src);
      if (c.ok) ctx.drawImage(g.it && g.it.cor ? tinta(src, c.img, g.it.cor, 'mult') : c.img, p[0] + sp.ox, p[1] + sp.oy);
    }
    else { ctx.fillStyle = '#4cc2ff'; losango(p[0], p[1] - 7); ctx.fill(); }
    ctx.globalAlpha = 1;
  }

  function laco() { if (E.sujo) desenhar(); requestAnimationFrame(laco); }

  /* ---------- camera and mouse ---------- */
  function telaParaMundo(sx, sy) {
    var r = tela.getBoundingClientRect();
    return [(sx - r.left - r.width / 2) / E.cam.z + E.cam.x, (sy - r.top - r.height / 2) / E.cam.z + E.cam.y];
  }

  function telaParaPiso(sx, sy) {   // the floor tile under the mouse (z = 0)
    var w = telaParaMundo(sx, sy), a = w[0] / MEIO_W, b = w[1] / MEIO_H;
    return { x: Math.round((a + b) / 2 / (E.espaco * E.fx)), y: Math.round((b - a) / 2 / (E.espaco * E.fy)) };
  }

  function acertar(sx, sy, todos) {
    var w = telaParaMundo(sx, sy);
    for (var i = E.desenhados.length - 1; i >= 0; i--) {
      var d = E.desenhados[i];
      if (w[0] < d.x || w[1] < d.y || w[0] >= d.x + d.w || w[1] >= d.y + d.h) continue;
      if (!todos && E.foco && !E.foco.has(d.it.id)) continue;
      if (!d.c || !d.c.mask) return d.it;
      var px = Math.floor(w[0] - d.x), py = Math.floor(w[1] - d.y);
      if (d.c.mask[py * d.w + px] > 40) return d.it;
    }
    return null;
  }

  function ajustar() {
    var L = limites(); if (!L) return;
    var pts = [mundo(L.x0 - 1, L.y0 - 1, 0), mundo(L.x1 + 1, L.y0 - 1, 0), mundo(L.x0 - 1, L.y1 + 1, 0), mundo(L.x1 + 1, L.y1 + 1, 0)];
    var topoZ = E.itens.length ? Math.max.apply(null, E.itens.map(function (it) { return it.z; })) + 1 : 1;
    pts.push(mundo(L.x0, L.y0, topoZ));
    var x0 = Math.min.apply(null, pts.map(function (p) { return p[0]; })), x1 = Math.max.apply(null, pts.map(function (p) { return p[0]; }));
    var y0 = Math.min.apply(null, pts.map(function (p) { return p[1]; })) - 40, y1 = Math.max.apply(null, pts.map(function (p) { return p[1]; }));
    var r = tela.getBoundingClientRect();
    var util = r.width - (E.editando ? 270 : 0);
    E.cam.z = Math.max(0.15, Math.min(2, Math.min(util / (x1 - x0 + 60), r.height / (y1 - y0 + 60))));
    E.cam.x = (x0 + x1) / 2 - (E.editando ? 135 / E.cam.z : 0); E.cam.y = (y0 + y1) / 2;
    E.sujo = true;
  }

  function zoomEm(f, sx, sy) {
    var antes = telaParaMundo(sx, sy);
    E.cam.z = Math.max(0.1, Math.min(6, E.cam.z * f));
    var depois = telaParaMundo(sx, sy);
    E.cam.x += antes[0] - depois[0]; E.cam.y += antes[1] - depois[1];
    E.sujo = true;
  }

  function centrarEm(it) {
    var c = centroDe(it); E.cam.x = c[0]; E.cam.y = c[1];
    if (E.cam.z < 0.9) E.cam.z = 1.2;
    E.sujo = true;
  }

  var toques = {}, arraste = null;
  tela.addEventListener('pointerdown', function (ev) {
    tela.setPointerCapture(ev.pointerId);
    toques[ev.pointerId] = [ev.clientX, ev.clientY];
    arraste = { x: ev.clientX, y: ev.clientY, cx: E.cam.x, cy: E.cam.y, moveu: false, dist: distToques() };
  });
  tela.addEventListener('pointermove', function (ev) {
    atualizarTecla(ev);
    if (toques[ev.pointerId]) toques[ev.pointerId] = [ev.clientX, ev.clientY];
    var n = Object.keys(toques).length;
    if (arraste && n >= 2) {
      var d = distToques(); if (arraste.dist && d) { zoomEm(d / arraste.dist, ev.clientX, ev.clientY); arraste.dist = d; }
      arraste.moveu = true; return;
    }
    if (arraste && n === 1) {
      var dx = ev.clientX - arraste.x, dy = ev.clientY - arraste.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) arraste.moveu = true;
      if (arraste.moveu) { tela.classList.add('arrastando'); E.cam.x = arraste.cx - dx / E.cam.z; E.cam.y = arraste.cy - dy / E.cam.z; E.sujo = true; esconderDica(); }
      return;
    }
    var it = acertar(ev.clientX, ev.clientY);
    if (it !== E.hover) { E.hover = it; E.sujo = true; }
    if (E.editando && (E.ferramenta || E.movendo != null)) {
      var a = alvoEm(ev, it);
      if (!E.alvo || a.x !== E.alvo.x || a.y !== E.alvo.y) { E.alvo = a; E.sujo = true; }
      esconderDica(); return;
    }
    if (it) mostrarDica(it, ev); else esconderDica();
  });
  function soltar(ev) {
    delete toques[ev.pointerId];
    tela.classList.remove('arrastando');
    if (arraste && !arraste.moveu && Object.keys(toques).length === 0) clique(ev);
    if (Object.keys(toques).length === 0) arraste = null;
  }
  function alvoEm(ev, it) {   // the tile a click would act on: the pile under the mouse, or the floor (the furni being moved is lifted)
    return it && it.id !== E.movendo ? { x: it.x, y: it.y } : telaParaPiso(ev.clientX, ev.clientY);
  }
  function clique(ev) {
    var it = acertar(ev.clientX, ev.clientY);
    if (E.editando && E.movendo != null) {            // the click that drops what Alt + click picked up
      var mv = E.porId[E.movendo], d = alvoEm(ev, it);
      if (d.x < 0 || d.y < 0 || d.x > LIM.coord || d.y > LIM.coord) return;   // nothing before the :ip corner or too far from it
      largar();
      if (mv) moverItem(mv, d.x, d.y);
      return;
    }
    // like in the game: Ctrl + click picks the furni up (removes it), Alt + click moves it
    if (E.editando && !E.escolhendo && it && (ev.ctrlKey || ev.metaKey)) { remover(it); avisoEdicao(); return; }
    if (E.editando && !E.escolhendo && it && ev.altKey) { pegar(it); return; }
    if (E.editando && E.ferramenta) {
      var a = it ? { x: it.x, y: it.y } : telaParaPiso(ev.clientX, ev.clientY);
      if (a.x < 0 || a.y < 0 || a.x > LIM.coord || a.y > LIM.coord) return;   // nothing before the :ip corner or too far from it
      if (E.pedidos[E.ferramenta] === 'c') return;   // its picture is still on the way: placed now, its height would be wrong
      colocar(E.ferramenta, a.x, a.y);
      return;
    }
    if (E.editando && E.escolhendo && E.sel) {
      if (it && it !== E.sel) alternarEscolhido(it);
      return;
    }
    selecionar(it);
  }
  tela.addEventListener('pointerup', soltar);
  tela.addEventListener('contextmenu', function (ev) { if (E.editando) ev.preventDefault(); });   // Ctrl + click opens the menu on a Mac
  tela.addEventListener('pointercancel', soltar);
  tela.addEventListener('pointerleave', function () { esconderDica(); if (E.hover || E.alvo) { E.hover = null; E.alvo = null; E.sujo = true; } });
  tela.addEventListener('wheel', function (ev) { ev.preventDefault(); zoomEm(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX, ev.clientY); }, { passive: false });
  function distToques() {
    var p = Object.keys(toques).map(function (k) { return toques[k]; });
    return p.length >= 2 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0;
  }

  function mostrarDica(it, ev) {
    var d = $('dica'), r = $('palco').getBoundingClientRect(), m = E.marcaPorId[it.id];
    d.innerHTML = '<b>' + esc(nomeCls(it.cls)) + '</b><br>' + esc(onde(it)) + ' · caixa ' + it.n + ' de ' + it.total +
      (nomePilha(it) ? '<br>' + esc(nomePilha(it)) : '') + (m ? '<br><span class="pill ' + esc(m.tipo) + '">' + esc(m.n) + '</span> ' + esc(m.texto.split('\n')[0]) : '');
    d.hidden = false;
    d.style.left = Math.min(ev.clientX - r.left + 14, r.width - 290) + 'px';
    d.style.top = (ev.clientY - r.top + 14) + 'px';
  }
  function esconderDica() { $('dica').hidden = true; }

  /* ---------- selection and panel ---------- */
  function ligadosDe(it) {
    if (!it || !it.w) return null;
    var s = new Set((it.w.e.items || []).concat(it.w.e.secondItems || []));
    return s.size ? s : null;
  }

  function selecionar(it, centrar) {
    E.sel = it || null;
    E.ligados = ligadosDe(E.sel);
    if (!E.sel) E.escolhendo = false;
    if (it && centrar) centrarEm(it);
    avisoEdicao();
    E.sujo = true;
    painelSel();
  }

  function icone(it) {
    var sp = escolherSprite(it);
    if (sp) return '<img src="' + esc(srcDe(sp.img)) + '" alt="">';
    if (it.glifo != null) return iconeGlifo(it.glifo, it.cor);
    return '<img alt="">';
  }
  function iconeGlifo(g, cor) {
    return '<span class="glifo" style="background:' + esc(cor || '#d8dce3') + ';color:' + corTexto(cor || 'rgb(216,220,227)') + '">' + esc(g) + '</span>';
  }

  function nomeVar(id) {
    id = String(id);
    if (id === 'n' || id === '0' || id === '') return null;
    if (E.varNome[id]) return E.varNome[id];
    if (VARS_INTERNAS[id]) return VARS_INTERNAS[id];
    var m = /^s(\d+)-(\d+)$/.exec(id);
    if (m) return 'compartilhada ' + m[1] + ' (do mobi ' + m[2] + ')';
    return 'variável ' + id;
  }

  function lista(ids) {
    return ids.map(function (id) {
      var it = E.porId[id];
      return it ? '<span class="ligacao" data-id="' + esc(id) + '">' + esc(nomeIt(it)) + ' (' + esc(onde(it)) + ')</span>' : 'mobi ' + esc(id);
    }).join('<br>');
  }

  // The fields of a box in the order the edit form shows them: a hand-made form (FORMS) or the field list decoded from
  // the exports (wired.json). A box with neither shows only what it really holds: its text if it has one and the
  // variables it points to; a box with nothing to configure (Começo de Jogo...) shows no field at all.
  function camposDe(it) {
    var e = it.w.e, w = E.wired[it.cls] || {}, campos = FORMS[it.cls] || w.opcoes;
    if (it.cls === CLS_API) return [['oculto']];
    if (campos) return campos;
    campos = [];
    if (w.formato === 'sem') return campos;
    if (e.config) campos.push(['texto', 'Texto']);
    (e.variableIds || []).forEach(function (id, i) { if (id && id !== '0') campos.push(['var', i, i ? 'Variável ' + (i + 1) : 'Variável']); });
    return campos;
  }
  function temCampo(c, e) {   // a slot this box does not have (e.g. the linear level-up system has 4 options, the exponential 5)
    if ((c[0] === 'num' || c[0] === 'op' || c[0] === 'bits' || c[0] === 'grade') && c[1] >= (e.options || []).length) return false;
    return !(c[0] === 'var' && c[1] >= (e.variableIds || []).length);
  }

  function gradeLeitura(o, ini, R) {
    var g = '';
    for (var gy = -R; gy <= R; gy++) for (var gx = -R; gx <= R; gx++) {
      var k = IDX_ESPIRAL[gx + ',' + gy], cl = (pisoLigado(o, ini, k) ? 'on' : '') + (gx === 0 && gy === 0 ? ' centro' : '');
      g += '<span' + (cl.trim() ? ' class="' + cl.trim() + '"' : '') + ' title="' + nomePiso([gx, gy]) + '"></span>';
    }
    return '<div class="grade" style="grid-template-columns: repeat(' + (2 * R + 1) + ', 1fr)">' + g + '</div>';
  }

  // The box's settings read-only, laid out like the edit form: the same labels in the same order, every value written
  // out in words. Rows only the reader needs (who owns the variable, sources, picked furni) come after.
  function leitura(it) {
    var e = it.w.e, o = e.options || [], v = e.variableIds || [], cls = it.cls, linhas = [];
    function add(a, b, vazio, largo) { if (b != null) linhas.push([a, b, !!vazio, !!largo]); }
    function dono(k) { return esc(DONO[String(k)] || ('código ' + k)); }
    var refVal = (cls === 'wf_act_change_var_val' || cls === 'wf_cnd_var_val_match') && o[2];
    camposDe(it).forEach(function (c) {
      if (!temCampo(c, e)) return;
      var val = o[c[1]];
      if (c[0] === 'oculto') {
        var tinha = E.apiTinha && E.apiTinha[it.id];
        add('Chaves da API', tinha ? 'apagadas ao abrir o arquivo, que tinha: leitura ' + (tinha[0] ? 'sim' : 'não') + ', escrita ' + (tinha[1] ? 'sim' : 'não')
          : 'não ficam no visualizador: são geradas no jogo', !tinha);
        if (o.length) add('Remoção em massa', o[0] ? 'permitida' : 'não permitida');
      }
      else if (c[0] === 'nome') add('Nome da variável', '<b>' + esc(e.config) + '</b>');
      else if (c[0] === 'texto') add(c[1], e.config ? '<b>' + esc(e.config).replace(/\t/g, ' <span class="sub">⇥</span> ') + '</b>' : 'vazio', !e.config);
      else if (c[0] === 'num') {
        if (refVal && c[1] === 4) add(c[2], 'a variável ' + esc(nomeVar(v[1]) || '—') + ' <span class="sub">(' + dono(o[5]) + ')</span>');
        else add(c[2], esc(String(val)));
      }
      else if (c[0] === 'op') { var x = c[3].filter(function (y) { return String(y[0]) === String(val); })[0]; add(c[2], esc(x ? x[1] : 'código ' + val)); }
      else if (c[0] === 'bits') {
        var on = c[3].filter(function (y) { return (val >> y[0]) & 1; }).map(function (y) { return y[1]; });
        add(c[2], esc(on.join(', ') || 'nenhum'), !on.length);
      }
      else if (c[0] === 'grade') add(c[2], gradeLeitura(o, c[1], c[3]), false, true);
      else if (c[0] === 'var') { var nv = nomeVar(v[c[1]]); add(c[2], nv ? esc(nv) : 'nenhuma', !nv); }
      else if (c[0] === 'sinal') add('Enviar sinal', o[1] ? 'para cada usuário' : o[0] ? 'para cada mobi' : 'uma vez');
    });
    if (it.w.tipo === 'effects') add('Atraso', e.delay ? (e.delay / 2).toString().replace('.', ',') + ' s <span class="sub">(' + esc(e.delay) + ' × 0,5 s)</span>' : 'nenhum', !e.delay);
    var fs = e.furniSources || [], us = e.userSources || [], itens = e.items || [];
    if (it.w.tipo !== 'variables' && (fs.indexOf(100) >= 0 || itens.length)) add('Mobis escolhidos', itens.length ? lista(itens) : 'nenhum', !itens.length);
    if (e.secondItems && e.secondItems.length) add('Outros mobis', lista(e.secondItems));
    if (/^wf_(act_(change_var_val|give_var|remove_var)|cnd_(var_val_match|has_var|neg_has_var))$/.test(cls)) {
      // which furni or user owns the variable: only the slots the holder really uses
      var quem = function (h, i) {
        var q = +h === 1 ? (FONTE_USU[us[i]] || 'código ' + us[i]) : +h === 0 ? (FONTE_MOBI[fs[i]] || 'código ' + fs[i]) : null;
        return q == null ? null : esc(q);
      };
      add('De quem', quem(o[0], 0));
      if (refVal) add('Referência de', quem(o[5], 1));
    } else if (it.w.tipo !== 'variables') {
      if (fs.length) add('Mobis vêm de', esc(fs.map(function (x) { return FONTE_MOBI[x] || 'código ' + x; }).join(' · ')));
      if (us.length) add('Usuários vêm de', esc(us.map(function (x) { return FONTE_USU[x] || 'código ' + x; }).join(' · ')));
    }
    return linhas;
  }

  function tecnico(it) {   // the raw preset entry, folded away: for whoever needs the numbers
    var e = it.w.e, l = [['options', e.options || []]];
    ['variableIds', 'furniSources', 'userSources'].forEach(function (k) { if ((e[k] || []).length) l.push([k, e[k]]); });
    return '<details class="tecnico"><summary>Dados técnicos</summary><dl class="conf">' + l.map(function (x) {
      return '<dt>' + x[0] + '</dt><dd class="mono">[' + esc(x[1].join(', ')) + ']</dd>';
    }).join('') + '</dl></details>';
  }

  function painelSel() {
    var it = E.sel, box = $('selecionado');
    if (!it) { box.innerHTML = '<p class="sub">' + (E.editando ? 'Escolha uma caixa na paleta e clique no chão, ou clique numa caixa para configurar.' : 'Clique numa caixa ou mobi.') + '</p>'; return; }
    var w = E.wired[it.cls], m = E.marcaPorId[it.id], nota = (E.pacote.notas || {})[it.id];
    var h = '<div class="cartao">' + icone(it) + '<div><div class="nome">' + esc(nomeIt(it)) +
      (it.w ? '<span class="tipo t-' + it.w.tipo + '">' + TIPOS[it.w.tipo] + '</span>' : '') + '</div><div class="mono">' + esc(it.cls) + '</div></div></div>';
    h += '<div class="local">' + esc(onde(it)) + ' · caixa <b>' + it.n + '</b> de ' + it.total + ', contando de baixo' +
      (nomePilha(it) && !E.editando ? '<br><span class="sub">' + esc(nomePilha(it)) + '</span>' : '') + '</div>';
    if (E.editando) h += formulario(it);
    else {
      if (m) h += itemMarca(m, false);
      if (nota) h += '<div class="marca-item info"><div class="txt">' + esc(nota) + '</div></div>';
      var ls = it.w ? leitura(it) : [];
      if (it.w && !ls.length) h += '<p class="sub">Nada para configurar nesta caixa.</p>';
      else if (it.w) h += '<div class="form leitura">' + ls.map(function (l) {
        return '<label' + (l[3] ? ' class="largo"' : '') + '>' + esc(l[0]) + '</label><div class="valor' + (l[2] ? ' vazio' : '') + (l[3] ? ' largo' : '') + '">' + l[1] + '</div>';
      }).join('') + '</div>';
      if (it.w && ls.length) h += tecnico(it);
    }
    // the game window's field list only helps while editing a box the viewer has no fields for, and stays folded
    if (E.editando && w && w.campos && !FORMS[it.cls] && !w.opcoes) h += '<details class="tecnico"><summary>Como é a janela no jogo</summary><p class="sub">' + esc(w.campos) + '</p></details>';
    var pilha = E.pilhas[it.x + ',' + it.y];
    if (pilha.length > 1) {
      h += '<div class="rotulo">Neste piso, de baixo para cima</div><ol class="pilha">' + pilha.map(function (q) {
        var mm = E.marcaPorId[q.id];
        return '<li data-id="' + esc(q.id) + '" class="' + (q.w ? 't-' + q.w.tipo : '') + (q === it ? ' atual' : '') + '"><span class="n">' + q.n + '</span>' + icone(q) +
          '<span>' + esc(nomeIt(q)) + (mm ? ' <span class="pill ' + esc(mm.tipo) + '">' + esc(mm.n) + '</span>' : '') + '</span></li>';
      }).join('') + '</ol>';
    }
    box.innerHTML = h;
    $('sec-sel').open = true;
  }

  function itemMarca(m, comOnde) {
    return '<div class="marca-item ' + esc(m.tipo) + (E.feitos[m.n] ? ' feita' : '') + '" data-id="' + esc(m.it.id) + '">' +
      '<div class="cab"><span class="num">' + esc(m.n) + '</span><span>' + esc(nomeIt(m.it)) + '</span>' +
      (comOnde ? '<span class="onde">' + esc(onde(m.it)) + ' · caixa ' + m.it.n + (nomePilha(m.it) ? ' · ' + esc(nomePilha(m.it)) : '') + '</span>' : '') + '</div>' +
      (m.texto ? '<div class="txt">' + esc(m.texto) + '</div>' : '') +
      '<label><input type="checkbox" data-feito="' + esc(m.n) + '"' + (E.feitos[m.n] ? ' checked' : '') + '> feito</label></div>';
  }

  function painel() {
    var pac = E.pacote, nW = Object.keys(E.wiredPorId).length;
    if (E.editando) {
      $('resumo').innerHTML = '<input data-proj="titulo" value="' + esc(pac.titulo || '') + '" placeholder="Título">' +
        '<textarea data-proj="descricao" placeholder="Descrição (opcional)" style="margin-top:6px">' + esc(pac.descricao || '') + '</textarea>' +
        '<div class="contagem"><span><b>' + E.itens.length + '</b> mobis</span><span><b>' + nW + '</b> caixas wired</span></div>';
    } else {
      $('resumo').innerHTML = '<h2 class="proj">' + esc(pac.titulo || 'Preset') + '</h2>' +
        '<div class="contagem"><span><b>' + E.itens.length + '</b> mobis</span><span><b>' + nW + '</b> caixas wired</span><span><b>' +
        Object.keys(E.pilhas).length + '</b> pisos</span></div>' +
        (pac.descricao ? '<p class="desc">' + esc(pac.descricao) + '</p>' : '');
    }
    document.title = (pac.titulo || 'Preset') + ' · Visualizador de Wired';
    $('titulo').textContent = pac.titulo || '';
    $('sec-marcas').hidden = !E.marcas.length;
    var faltam = E.marcas.filter(function (m) { return !E.feitos[m.n]; }).length;
    $('marcas-n').textContent = !E.marcas.length ? '' : faltam ? 'faltam ' + faltam + ' de ' + E.marcas.length : 'tudo feito';
    $('marcas').innerHTML = E.marcas.map(function (m) { return itemMarca(m, true); }).join('');
    $('sec-passos').hidden = !(pac.passos && pac.passos.length);
    painelPassos();
    painelSel();
  }

  function painelPassos() {
    var ps = E.pacote.passos || [];
    if (!ps.length) return;
    var p = ps[E.passo] || ps[0];
    $('passos').innerHTML = '<div class="passo-nav"><button data-passo="-1">‹ Anterior</button><span>' + (E.passo + 1) + ' de ' + ps.length +
      '</span><button data-passo="1">Próximo ›</button></div><div><b>' + esc(p.titulo || '') + '</b></div><div class="passo-txt">' + esc(p.texto || '') + '</div>' +
      '<p><button data-passo="todos">Ver tudo</button></p>';
  }

  function irPasso(i) {
    var ps = E.pacote.passos || [];
    if (!ps.length) return;
    E.passo = Math.max(0, Math.min(ps.length - 1, i));
    var p = ps[E.passo], ids = new Set();
    (p.ids || []).forEach(function (id) { ids.add(id); });
    (p.marcas || []).forEach(function (n) { var m = E.marcas.find(function (q) { return q.n === n; }); if (m) ids.add(m.it.id); });
    (p.pisos || []).forEach(function (pos) { var it = porPosicao(pos); if (it) E.pilhas[it.x + ',' + it.y].forEach(function (q) { ids.add(q.id); }); });
    E.foco = ids.size ? ids : null;
    painelPassos();
    if (ids.size) { var prim = E.porId[ids.values().next().value]; selecionar(prim, true); } else ajustar();
    E.sujo = true;
  }

  function aplicarFiltro() {
    if (E.soMarcados && E.marcas.length) E.foco = new Set(E.marcas.filter(function (m) { return !E.feitos[m.n]; }).map(function (m) { return m.it.id; }));
    else if (E.passo < 0) E.foco = null;
    E.sujo = true;
  }

  /* ---------- furni from the site's picture service (servidor/mobis.py) and the furni menu ---------- */
  var RE_IMG_M = /^[0-9a-f]{16}_[0-7]_[0-9]{1,3}\.png$/, RE_CLS_M = /^[A-Za-z0-9_.\-]{1,80}(\*[0-9]{1,4})?$/;
  var CATS_M = [['', 'Todas as categorias'], ['recentes', 'Usados por último'], ['chair', 'Cadeiras e sofás'], ['table', 'Mesas'],
    ['bed', 'Camas'], ['shelf', 'Estantes'], ['rug', 'Tapetes'], ['floor', 'Pisos'], ['lighting', 'Luzes'], ['divider', 'Divisórias'],
    ['gate', 'Portões'], ['games', 'Jogos'], ['music sound_fx', 'Som e música'], ['roller', 'Rolos'], ['teleport', 'Teleportes'],
    ['trophy', 'Troféus'], ['pets', 'Mascotes'], ['vending_machine', 'Máquinas de itens'],
    ['wired wired_trigger wired_effect wired_condition wired_add_on', 'Wired'], ['other', 'Outros']];
  var filaM = [], ativosM = 0;

  function apiMobis() {   // where this copy of the site has its furni service, or null (a one-file view has none)
    var m = document.querySelector('meta[name="vw-mobis"]');
    if (!m || !m.content || !/^https?:$/.test(location.protocol)) return null;
    try { var u = new URL(m.content, baseDoLink()); return u.origin === location.origin ? u.href.replace(/\/+$/, '') : null; } catch (e) { return null; }
  }

  function versaoMobis() {   // the drawing version of the service's pictures: a new one makes browsers ask again
    var m = document.querySelector('meta[name="vw-mobis"]'), v = m && m.getAttribute('data-v');
    return v && /^\d{1,4}$/.test(v) ? '?v=' + v : '';
  }

  function urlIcone(api, cls) { return api + '/icone/' + encodeURIComponent(cls) + versaoMobis(); }

  function faltaImagem(cls) { return !E.sprites[cls] && !E.wired[cls] && glifoDe(cls, null) == null && RE_CLS_M.test(cls); }

  function entradaMobi(d, api) {   // a sprite entry from the service, checked, with its pictures' addresses; or null
    if (!ehObj(d) || !Array.isArray(d.dims) || d.dims.length !== 3 || !ehObj(d.dirs)) return null;
    if (!d.dims.every(function (n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 100; }) || d.dims[0] < 1 || d.dims[1] < 1) return null;
    var dirs = Object.create(null), n = 0;
    for (var k in d.dirs) {
      if (!/^[0-7]$/.test(k) || !ehObj(d.dirs[k])) return null;
      dirs[k] = Object.create(null);
      for (var s in d.dirs[k]) {
        var p = d.dirs[k][s];
        if (!/^\d{1,3}$/.test(s) || !ehObj(p) || typeof p.img !== 'string' || !RE_IMG_M.test(p.img)) return null;
        if (![p.ox, p.oy, p.w, p.h].every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 4096; }) || p.w < 1 || p.h < 1) return null;
        dirs[k][s] = { img: api + '/img/' + p.img, ox: p.ox, oy: p.oy, w: p.w, h: p.h };
        n++;
      }
    }
    if (!n) return null;
    return { fonte: 'site', dims: [Math.round(d.dims[0]), Math.round(d.dims[1]), d.dims[2]], dirs: dirs,
             dir: Number.isInteger(d.dir) && d.dir >= 0 && d.dir <= 7 ? d.dir : null, nome: typeof d.nome === 'string' ? d.nome.slice(0, 120) : '' };
  }

  function pedirMobi(cls) {   // promise of the furni's sprite entry; the service is asked once per furni
    if (E.sprites[cls]) return Promise.resolve(E.sprites[cls]);
    if (E.promessas[cls]) return E.promessas[cls];
    if (!apiMobis() || !faltaImagem(cls) || E.pedidos[cls] === 'x') return Promise.reject(erroNosso('sem imagem'));
    E.pedidos[cls] = 'c';
    var p = E.promessas[cls] = new Promise(function (ok, falha) { filaM.push({ cls: cls, ok: ok, falha: falha }); proximoMobi(); });
    mostrarCarregando();
    return p;
  }

  function proximoMobi() { while (ativosM < 6 && filaM.length) baixarMobi(filaM.shift()); }

  function baixarMobi(t) {
    var api = apiMobis();
    ativosM++;
    fetch(api + '/sprite/' + encodeURIComponent(t.cls) + versaoMobis(), { credentials: 'omit' })
      .then(function (r) {
        if (!r.ok) { var e = erroNosso('erro ' + r.status); e.status = r.status; throw e; }
        return r.json();
      })
      .then(function (d) {
        var e = entradaMobi(d, api);
        if (!e) throw erroNosso('formato');
        E.sprites[t.cls] = e;
        if (e.nome) E.nomeMobi[t.cls] = e.nome;
        delete E.pedidos[t.cls];
        E.chegaram.push(t.cls);
        t.ok(e);
      })
      .catch(function (e) {
        E.pedidos[t.cls] = 'x';
        // busy or a network hiccup: asked again a minute later; a furni the service cannot draw stays a block
        if (!e.status || e.status === 429 || e.status >= 500) setTimeout(function () { if (E.pedidos[t.cls] === 'x') delete E.pedidos[t.cls]; }, 60000);
        t.falha(e);
      })
      .then(function () { ativosM--; delete E.promessas[t.cls]; proximoMobi(); chegou(); });
  }

  function chegou() {   // pictures arrived: the scene is rebuilt once for all of them, not once per furni
    mostrarCarregando();
    if (E.tChegou) return;
    E.tChegou = setTimeout(function () {
      E.tChegou = null;
      var vieram = E.chegaram;
      E.chegaram = [];
      if (E.pacote && vieram.length) {
        montar();
        if (!emUso()) painel();
      }
      if (E.editando) { mobisDetalhe(); avisoEdicao(); }
      E.sujo = true;
    }, 80);
  }
  function emUso() {   // someone is typing in the panel: drawing it again would take the text box away
    var a = document.activeElement;
    return !!(a && a.closest && a.closest('#painel') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }

  function buscarImagens() {   // asks the service for every furni on stage that has no picture
    if (!apiMobis()) return;
    var vistos = Object.create(null);
    E.itens.forEach(function (it) {
      if (vistos[it.cls]) return;
      vistos[it.cls] = 1;
      if (faltaImagem(it.cls) && !E.pedidos[it.cls]) pedirMobi(it.cls).catch(function () {});
    });
  }

  function mostrarCarregando() {
    var n = 0, b = $('carregando');
    for (var k in E.pedidos) if (E.pedidos[k] === 'c') n++;
    b.hidden = !n || !E.pacote;
    if (n) b.textContent = 'Buscando a imagem de ' + n + (n === 1 ? ' mobi…' : ' mobis…');
  }

  function nomeMobi(cls) {   // the furni's name in the game, when the service, a one-file view or the furni list gave it
    if (E.nomeMobi[cls]) return E.nomeMobi[cls];
    var sp = E.sprites[cls];
    if (sp && typeof sp.nome === 'string' && sp.nome) return sp.nome.slice(0, 120);
    var m = E.catM && E.catM.porBase[cls.split('*')[0]];
    return m ? m.nome : '';
  }
  function dimsCatalogo(cls) {   // a furni's size from the furni list, while its picture is not here
    var m = E.catM && E.catM.porBase[cls.split('*')[0]];
    return m ? [m.x, m.y, 1] : null;
  }

  function direcoes(cls) {
    var sp = spriteDe(cls);
    return sp && sp.dirs ? Object.keys(sp.dirs).map(Number).sort(function (a, b) { return a - b; }) : [];
  }
  function rotacaoInicial(cls) {   // the direction a furni is placed in: the one chosen in the menu, the game's default, or its first
    var ds = direcoes(cls), sp = spriteDe(cls);
    if (!ds.length) return 0;
    if (E.ferramenta === cls && E.rotFer != null && ds.indexOf(E.rotFer) >= 0) return E.rotFer;
    if (sp.dir != null && ds.indexOf(sp.dir) >= 0) return sp.dir;
    return ds.indexOf(0) >= 0 ? 0 : ds[0];
  }
  function proximaDir(cls, r) {   // "Girar": the furni's next direction, skipping the ones it does not have
    var ds = direcoes(cls);
    if (ds.length < 2) return (r + 2) % 8;
    for (var i = 0; i < ds.length; i++) if (ds[i] > r) return ds[i];
    return ds[0];
  }

  function recentes() {
    try {
      var r = JSON.parse(localStorage.getItem('vw:mobis-recentes') || '[]');
      return Array.isArray(r) ? r.filter(function (c) { return typeof c === 'string' && RE_CLS_M.test(c); }).slice(0, 24) : [];
    } catch (e) { return []; }
  }
  function lembrarMobi(cls) {
    var r = recentes().filter(function (c) { return c !== cls; });
    r.unshift(cls);
    try { localStorage.setItem('vw:mobis-recentes', JSON.stringify(r.slice(0, 24))); } catch (e) { /* private mode */ }
  }

  function norm(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  function carregarCatalogo() {
    if (E.catM || E.catEstado === 'c') return;
    var api = apiMobis();
    if (!api) { E.catEstado = 'sem'; mobisLista(); return; }
    E.catEstado = 'c';
    mobisLista();
    fetch(api + '/catalogo', { credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw erroNosso('erro ' + r.status); return r.json(); })
      .then(function (d) {
        E.catM = lerCatalogo(d); E.catEstado = 'ok';
        mobisLista();
        if (E.pacote) { montar(); if (!emUso()) painel(); }   // names and sizes of furni still without a picture
      })
      .catch(function () { E.catEstado = 'erro'; mobisLista(); });
  }

  function lerCatalogo(d) {   // the furni list from the service, checked value by value
    if (!ehObj(d) || !Array.isArray(d.m) || !Array.isArray(d.cats) || d.m.length > 40000) throw erroNosso('formato');
    var cats = d.cats.map(function (c) { return typeof c === 'string' ? c.slice(0, 40) : 'other'; });
    var inteiro = function (v, a, b, pad) { return Number.isInteger(v) && v >= a && v <= b ? v : pad; };
    var lista = [], porBase = Object.create(null);
    d.m.forEach(function (e) {
      if (!Array.isArray(e) || typeof e[0] !== 'string' || !/^[A-Za-z0-9_.\-]{1,80}$/.test(e[0]) || porBase[e[0]]) return;
      var nome = typeof e[1] === 'string' && e[1].trim() ? e[1].slice(0, 120) : e[0];
      var vars = (Array.isArray(e[7]) ? e[7] : []).filter(function (v) { return Array.isArray(v) && Number.isInteger(v[0]) && v[0] >= 0 && v[0] < 10000; })
        .map(function (v) { return [v[0], typeof v[1] === 'string' && /^[0-9a-f]{6}$/.test(v[1]) ? v[1] : '']; });
      var outros = (Array.isArray(e[8]) ? e[8] : []).filter(function (s) { return typeof s === 'string'; }).map(function (s) { return s.slice(0, 120); });
      var m = { base: e[0], nome: nome, nomeN: norm(nome), x: inteiro(e[2], 1, 64, 1), y: inteiro(e[3], 1, 64, 1), cat: cats[e[4]] || 'other', bc: e[5] === 1,
                dir: inteiro(e[6], 0, 7, 0), vars: vars.length ? vars : null, zero: e[9] === 1,
                chave: ' ' + norm(nome + ' ' + outros.join(' ')) + ' ' + e[0].toLowerCase().replace(/[_.\-]+/g, ' ') + ' ' + e[0].toLowerCase() };
      lista.push(m); porBase[m.base] = m;
    });
    return { lista: lista, porBase: porBase };
  }

  function clsVar(m, n) { return n || m.zero ? m.base + '*' + n : m.base; }   // some furni exist only as "base*0", "base*1"…

  function mobisAchados() {   // the furni list after the category, "BC only" and the search words, best matches first
    var q = norm($('mobis-busca').value.trim()), cat = $('mobis-cat').value, termos = q.split(/[\s*]+/).filter(Boolean), lista;
    if (cat === 'recentes') {
      lista = [];
      var vistos = Object.create(null);
      recentes().forEach(function (c) { var m = E.catM.porBase[c.split('*')[0]]; if (m && !vistos[m.base]) { vistos[m.base] = 1; lista.push(m); } });
    } else {
      var cats = cat ? cat.split(' ') : null;
      lista = cats ? E.catM.lista.filter(function (m) { return cats.indexOf(m.cat) >= 0; }) : E.catM.lista;
    }
    if (E.mBc) lista = lista.filter(function (m) { return m.bc; });
    if (!termos.length) return lista;
    var res = [], frase = termos.join(' ');
    lista.forEach(function (m, i) {
      var pts = 0;
      for (var k = 0; k < termos.length; k++) {   // every word must be there; the start of the name counts most
        var p = m.chave.indexOf(' ' + termos[k]);
        if (p === 0) pts += 3; else if (p > 0) pts += 2; else if (m.chave.indexOf(termos[k]) > 0) pts += 1; else return;
      }
      // the words together, in the order typed: the name itself first, then names that start with them
      if (m.nomeN === frase) pts += 8; else if (m.nomeN.indexOf(frase) === 0) pts += 4; else if (m.chave.indexOf(' ' + frase) > 0) pts += 2;
      res.push([pts, i, m]);
    });
    res.sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; });
    return res.map(function (r) { return r[2]; });
  }

  function mobisLista() {
    var box = $('mobis-grade'), info = $('mobis-info');
    if (E.catEstado !== 'ok') {
      info.textContent = '';
      box.innerHTML = '<p class="sub m-aviso">' + (E.catEstado === 'sem' ? 'A lista de mobis do Habbo vem do site: aqui só aparecem as caixas wired e os mobis que vieram com este arquivo.' :
        E.catEstado === 'erro' ? 'A lista de mobis não carregou. <button data-m="recarregar">Tentar de novo</button>' : 'Carregando a lista de mobis do Habbo…') + '</p>';
      return;
    }
    var achados = mobisAchados(), api = apiMobis(), ult = $('mobis-cat').value === 'recentes' ? recentes() : null;
    info.textContent = achados.length ? achados.length.toLocaleString('pt-BR') + (achados.length === 1 ? ' mobi' : ' mobis') : '';
    box.innerHTML = achados.slice(0, E.mMax).map(function (m) {
      var n = m.vars ? m.vars[0][0] : 0;
      if (ult) { var r = ult.find(function (c) { return c.split('*')[0] === m.base; }); if (r) n = +(r.split('*')[1] || 0); }
      return '<button class="m-item' + (E.mSel === m ? ' ativo' : '') + '" data-base="' + esc(m.base) + '" data-n="' + n + '" title="' +
        esc(m.nome + '\n' + m.base + ' · ' + m.x + ' × ' + m.y + (m.bc ? ' · BC' : '') + (m.vars ? ' · ' + m.vars.length + ' cores' : '')) + '">' +
        '<img loading="lazy" src="' + esc(urlIcone(api, clsVar(m, n))) + '" alt="">' +
        '<span>' + esc(m.nome) + '</span>' + (m.vars ? '<i class="m-cores">' + m.vars.length + '</i>' : '') + (m.bc ? '<i class="m-bc">BC</i>' : '') + '</button>';
    }).join('') + (achados.length > E.mMax ? '<button class="m-mais" data-m="mais">Mostrar mais (' + (achados.length - E.mMax).toLocaleString('pt-BR') + ' restantes)</button>' :
      achados.length ? '' : '<p class="sub m-aviso">Nenhum mobi encontrado' + (E.mBc ? ' entre os BC' : '') + '.</p>');
  }

  function mobiDaFerramenta() { return E.mSel && E.ferramenta && E.ferramenta.split('*')[0] === E.mSel.base ? E.mSel : null; }

  function mobisMarcar() {   // the chosen tile, without drawing the list again (its icons and its scroll stay)
    if (!mobiDaFerramenta()) E.mSel = null;
    Array.prototype.forEach.call($('mobis-grade').querySelectorAll('.m-item'), function (b) { b.classList.toggle('ativo', !!E.mSel && b.dataset.base === E.mSel.base); });
    mobisDetalhe();
  }

  function mobisDetalhe() {
    var box = $('mobis-detalhe'), m = mobiDaFerramenta();
    box.hidden = !m;
    if (!m) { box.innerHTML = ''; return; }
    var cls = E.ferramenta, sp = E.sprites[cls], est = E.pedidos[cls], api = apiMobis();
    var pic = sp ? spriteDir(cls, rotacaoInicial(cls), null) : null;
    var h = '<div class="m-topo"><div class="m-prev"><img src="' + esc(pic ? srcDe(pic.img) : urlIcone(api, cls)) + '" alt=""></div>' +
      '<div class="m-info"><b>' + esc(nomeMobi(cls) || m.nome) + '</b><span class="mono">' + esc(cls) + '</span><span class="sub">' + m.x + ' × ' + m.y +
      (m.x * m.y > 1 ? ' pisos' : ' piso') + (sp ? ' · altura ' + String(+sp.dims[2].toFixed(2)).replace('.', ',') : '') + (m.bc ? ' · BC' : '') + '</span></div></div>';
    if (m.vars) h += '<div class="m-vars" title="Cores">' + m.vars.map(function (v) {
      var c = clsVar(m, v[0]);
      return '<button data-var="' + v[0] + '"' + (c === cls ? ' class="ativo"' : '') + ' title="' + esc(c) + '"' +
        (v[1] ? ' style="--amostra:#' + v[1] + '"' : '') + '><img loading="lazy" src="' + esc(urlIcone(api, c)) + '" alt=""></button>';
    }).join('') + '</div>';
    h += '<div class="m-acoes">' + (direcoes(cls).length > 1 ? '<button data-m="girar" title="Direção em que o mobi vai ser colocado">Girar</button>' : '') +
      '<button data-m="soltar">Soltar</button></div>';
    h += '<p class="sub">' + (est === 'c' ? 'Carregando a imagem…' : est === 'x' && !sp ? 'Este mobi não tem imagem aqui: ele entra como um bloco do tamanho dele.' :
      'Clique no chão ou num stack para colocar. <kbd>Esc</kbd> solta.') + '</p>';
    box.innerHTML = h;
  }

  function escolherMobi(m, n, trocarCor) {
    var cls = clsVar(m, n);
    if (E.ferramenta === cls && !trocarCor) { E.ferramenta = null; E.alvo = null; mobisMarcar(); avisoEdicao(); E.sujo = true; return; }   // a second click puts it down
    if (E.ferramenta === cls) return;
    E.movendo = null; document.body.classList.remove('movendo'); E.escolhendo = false;
    E.mSel = m; E.ferramenta = cls; E.rotFer = null;
    mobisMarcar(); avisoEdicao(); E.sujo = true;
    if (!E.sprites[cls]) pedirMobi(cls).then(null, function () {}).then(function () { if (E.ferramenta === cls) { mobisDetalhe(); avisoEdicao(); E.sujo = true; } });
  }

  function abas() {   // the editor's palette: wired boxes or the furni list
    var mob = E.aba === 'mobis';
    $('pal-wired').hidden = mob; $('pal-mobis').hidden = !mob;
    $('paleta').classList.toggle('largo', mob);
    Array.prototype.forEach.call(document.querySelectorAll('[data-aba]'), function (b) { b.classList.toggle('ativo', b.dataset.aba === E.aba); b.setAttribute('aria-selected', b.dataset.aba === E.aba); });
    if (!mob) return;
    if (!$('mobis-cat').options.length) $('mobis-cat').innerHTML = CATS_M.map(function (c) { return '<option value="' + c[0] + '">' + c[1] + '</option>'; }).join('');
    if (!E.catM) carregarCatalogo();
    else if (!$('mobis-grade').children.length) mobisLista();
    mobisMarcar();
  }

  /* ---------- editor ---------- */
  function editar(ligar) {
    if (!E.pacote && ligar) { novoProjeto(); return; }
    E.editando = ligar;
    E.ferramenta = null; E.escolhendo = false; E.alvo = null; E.movendo = null;
    document.body.classList.remove('movendo');
    if (!ligar) atualizarTecla({});
    $('bt-editar').classList.toggle('ativo', ligar);
    $('bt-editar').lastElementChild.textContent = ligar ? 'Concluir' : 'Editar';
    $('bt-desfazer').hidden = !ligar;
    $('paleta').hidden = !ligar;
    document.body.classList.toggle('editando', ligar);
    if (ligar) { E.foco = null; E.passo = -1; paleta(); }
    avisoEdicao();
    if (E.pacote) { painel(); ajustar(); }
  }

  function avisoEdicao() {
    var a = $('aviso-edicao'), mv = E.editando && E.movendo != null ? E.porId[E.movendo] : null;
    if (mv) { a.hidden = false; a.textContent = 'Movendo: ' + nomeIt(mv) + ' — clique no piso ou no stack de destino. Esc cancela.'; }
    else if (E.editando && E.escolhendo && E.sel) { a.hidden = false; a.textContent = 'Clique nos mobis que esta caixa escolhe (de novo para tirar). Esc ou "Terminar" para voltar.'; }
    else if (E.editando && E.ferramenta) { a.hidden = false; a.textContent = 'Colocando: ' + nomeCls(E.ferramenta) + ' — clique no chão ou num stack. Esc solta.'; }
    else a.hidden = true;
  }

  function catDe(cls) { var w = E.wired[cls]; return w ? (CATS.indexOf(w.cat) >= 0 ? w.cat : 'Outros') : 'Outros'; }

  function paleta() {
    abas();
    $('paleta-cats').innerHTML = CATS.map(function (c) { return '<button data-cat="' + c + '"' + (c === E.cat ? ' class="ativo"' : '') + '>' + c + '</button>'; }).join('');
    var q = $('paleta-busca').value.trim().toLowerCase();
    var classes = Object.keys(E.wired).filter(function (c) { return E.wired[c].modelo || /^wf_(antenna|button|upcounter|game_upcounter|label|tile|colortile)/.test(c); });
    Object.keys(E.sprites).forEach(function (c) { if (!E.wired[c] && E.sprites[c].fonte !== 'site' && !/^(cat|dog|clothing_|badge_display|present_gen|post_it)/.test(c)) classes.push(c); });
    ['num'].concat(LETRAS_BC).forEach(function (l) { var c = 'bc_alpha1_' + l + '_recolorable'; if (classes.indexOf(c) < 0) classes.push(c); });
    classes = classes.filter(function (c) {
      if (q) return c.toLowerCase().indexOf(q) >= 0 || nomeCls(c).toLowerCase().indexOf(q) >= 0;
      return catDe(c) === E.cat;
    }).sort(function (a, b) { return nomeCls(a).localeCompare(nomeCls(b), 'pt'); });
    $('paleta-lista').innerHTML = classes.map(function (c) {
      var sp = spriteDir(c, 2, null);
      return '<div class="pal-item' + (c === E.ferramenta ? ' ativo' : '') + '" data-cls="' + esc(c) + '" title="' + esc(c) + '">' +
        (sp ? '<img src="' + esc(srcDe(sp.img)) + '" alt="">' : glifoDe(c, null) != null ? iconeGlifo(c === 'bc_alpha1_num_recolorable' ? '0–9' : glifoDe(c, null), null) :
          '<span class="sem"></span>') + '<span>' + esc(nomeCls(c)) + '</span></div>';
    }).join('') || '<p class="sub">Nada encontrado.</p>';
  }

  function guardar() {   // undo point, taken before every change
    E.historico.push(JSON.stringify(E.pacote));
    if (E.historico.length > 80) E.historico.shift();
  }

  function mudou() {
    try { validar(E.pacote); }
    catch (e) {   // an edit that leaves the project out of the rules is taken back
      var selId = E.sel ? E.sel.id : null;
      if (E.historico.length) E.pacote = JSON.parse(E.historico.pop());
      E.sel = null; montar(); E.sel = selId != null ? E.porId[selId] || null : null; E.ligados = ligadosDe(E.sel); painel();
      aviso('Essa mudança não foi aceita: ' + (e.nosso ? e.message : 'o projeto ficaria inválido') + '.');
      return;
    }
    montar(); painel();
    if (/^#w1=/.test(location.hash)) history.replaceState(null, '', location.href.split('#')[0]);
    try { localStorage.setItem('vw:rascunho', JSON.stringify(E.pacote)); } catch (e) { /* too big or private mode */ }
  }

  function desfazer() {
    if (!E.historico.length) return;
    if (E.movendo != null) largar();
    var selId = E.sel ? E.sel.id : null;
    E.pacote = JSON.parse(E.historico.pop());
    E.sel = null; montar(); E.sel = E.porId[selId] || null; E.ligados = ligadosDe(E.sel); painel();
  }

  function alturaDe(f) {
    var m = E.wired[f.className] && E.wired[f.className].modelo;
    if (m) return m.altura;
    var sp = spriteDe(f.className);
    return sp && sp.dims ? sp.dims[2] : 1;
  }

  function pegada(cls, rot) {   // [dx, dy]: the tiles a furni covers in a direction
    // Habbo: in directions 0 and 4 the furni list's x size runs along the room's x, in 2 and 6 the sizes swap
    // (the game's own pictures agree: a 2 x 1 fence in direction 0 runs along x).
    var sp = spriteDe(cls), d = sp && sp.dims ? sp.dims : dimsCatalogo(cls) || [1, 1, 0.5];
    return rot === 2 || rot === 6 ? [d[1], d[0]] : [d[0], d[1]];
  }

  function alturaSob(x, y, dx, dy, fora) {   // the top of the furni under a dx × dy area (furni bigger than a tile count where they reach)
    var z = 0;
    E.pacote.preset.furni.forEach(function (f) {
      if (fora && fora(f)) return;
      var p = pegada(f.className, f.rotation || 0);
      if (f.location.x < x + dx && x < f.location.x + p[0] && f.location.y < y + dy && y < f.location.y + p[1]) z = Math.max(z, f.location.z + alturaDe(f));
    });
    return Math.round(z * 1000) / 1000;
  }

  function topo(x, y) { return alturaSob(x, y, 1, 1, null); }

  function empilhar(x, y, ordem) {   // puts a tile's furni one on top of the other, in the given order, over any bigger furni reaching the tile
    var z = alturaSob(x, y, 1, 1, function (f) { return f.location.x === x && f.location.y === y; });
    ordem.forEach(function (f) { f.location.z = Math.round(z * 1000) / 1000; z += alturaDe(f); });
  }

  function furniDoPiso(x, y) {
    return E.pacote.preset.furni.filter(function (f) { return f.location.x === x && f.location.y === y; })
      .sort(function (a, b) { return a.location.z - b.location.z || a.id - b.id; });
  }

  function nomeLivre(base) {
    var vm = E.pacote.preset.wired.variables_map, i = 1;
    while (vm[base + i] !== undefined) i++;
    return base + i;
  }

  function colocar(cls, x, y) {
    guardar();
    var pr = E.pacote.preset, id = pr.furni.reduce(function (m, f) { return Math.max(m, f.id); }, 0) + 1;
    var n = pr.furni.filter(function (f) { return f.className === cls; }).length;
    var rot = rotacaoInicial(cls), pg = pegada(cls, rot);
    var f = { rotation: rot, name: cls + '[' + n + ']', className: cls, location: { x: x, y: y, z: alturaSob(x, y, pg[0], pg[1], null) }, id: id };
    if (glifoDe(cls, null) != null) {
      f.state = '0';
      pr.recolorables = pr.recolorables || [];
      pr.recolorables.push({ red: '255', green: '255', blue: '255', furniId: id });
    }
    pr.furni.push(f);
    if (!E.wired[cls] && glifoDe(cls, null) == null) lembrarMobi(cls);
    var m = E.wired[cls] && E.wired[cls].modelo;
    if (m) {
      var e = JSON.parse(JSON.stringify(m.e)); e.wiredId = id;
      if (m.tipo === 'variables') {
        var nome = nomeLivre(cls === 'wf_var_context' ? 'ctx' : cls === 'wf_var_pointer' ? 'ptr' : 'var');
        var vid = String(900000 + id);
        e.config = nome;
        if (TEM_VALOR[cls] != null) e.options[TEM_VALOR[cls]] = 1;   // a variable that holds a number, like the printer's
        e.variableId = (cls === 'wf_var_context' || cls === 'wf_var_pointer') ? '' : vid;
        pr.wired.variables_map[nome] = vid;
      }
      pr.wired[m.tipo].push(e);
    }
    mudou();
    selecionar(E.porId[id]);
  }

  function remover(it) {
    guardar();
    var pr = E.pacote.preset, id = it.id;
    if (E.movendo === id) largar();
    pr.furni = pr.furni.filter(function (f) { return f.id !== id; });
    Object.keys(TIPOS).forEach(function (k) {
      pr.wired[k] = pr.wired[k].filter(function (e) { return e.wiredId !== id; });
      pr.wired[k].forEach(function (e) {
        e.items = (e.items || []).filter(function (i) { return i !== id; });
        e.secondItems = (e.secondItems || []).filter(function (i) { return i !== id; });
      });
    });
    if (it.w && it.w.tipo === 'variables') {
      var vm = pr.wired.variables_map, vid = vm[it.w.e.config];
      delete vm[it.w.e.config];
      Object.keys(TIPOS).forEach(function (k) { pr.wired[k].forEach(function (e) {
        e.variableIds = (e.variableIds || []).map(function (v) { return String(v) === String(vid) ? '0' : v; }); }); });
    }
    pr.recolorables = pr.recolorables.filter(function (r) { return r.furniId !== id; });
    E.pacote.marcas = E.pacote.marcas.filter(function (m) { return m.id !== id; });
    delete E.pacote.notas[id];
    empilhar(it.x, it.y, furniDoPiso(it.x, it.y));
    if (!furniDoPiso(it.x, it.y).length) delete E.pacote.nomes[it.x + ',' + it.y];
    E.sel = null;
    renumerarMarcas();
    mudou();
  }

  function moverNaPilha(it, d) {
    var pilha = furniDoPiso(it.x, it.y), i = pilha.findIndex(function (f) { return f.id === it.id; }), j = i + d;
    if (j < 0 || j >= pilha.length) return;
    guardar();
    var t = pilha[i]; pilha[i] = pilha[j]; pilha[j] = t;
    empilhar(it.x, it.y, pilha);
    mudou();
  }

  function pegar(it) {   // Alt + click: the furni follows the mouse until the next click drops it
    E.ferramenta = null; E.escolhendo = false;
    E.movendo = it.id; E.alvo = { x: it.x, y: it.y };
    document.body.classList.add('movendo');
    paleta(); avisoEdicao(); esconderDica();
    E.sujo = true;
  }

  function largar() {   // ends a move without changing anything
    E.movendo = null; E.alvo = null;
    document.body.classList.remove('movendo');
    avisoEdicao(); E.sujo = true;
  }

  function moverItem(it, nx, ny) {   // one furni to the top of another tile's pile; what stood above it comes down
    var f = E.pacote.preset.furni.find(function (q) { return q.id === it.id; });
    if (!f) return;
    var ox = f.location.x, oy = f.location.y, mesmo = ox === nx && oy === ny;
    var destino = furniDoPiso(nx, ny).filter(function (q) { return q.id !== f.id; });
    if (mesmo && destino.every(function (q) { return q.location.z < f.location.z; })) { selecionar(E.porId[f.id]); return; }   // already on top
    guardar();
    f.location.x = nx; f.location.y = ny;
    empilhar(nx, ny, destino.concat([f]));
    if (!mesmo) {
      var resto = furniDoPiso(ox, oy), k = ox + ',' + oy, kn = nx + ',' + ny;
      empilhar(ox, oy, resto);
      if (!resto.length && E.pacote.nomes[k]) {   // the last furni of a named stack takes the name along, if the new tile has none
        if (!E.pacote.nomes[kn]) E.pacote.nomes[kn] = E.pacote.nomes[k];
        delete E.pacote.nomes[k];
      }
    }
    mudou();
    selecionar(E.porId[f.id]);
  }

  function moverPilha(it, dx, dy) {
    var nx = it.x + dx, ny = it.y + dy;
    if (furniDoPiso(nx, ny).length) { alert('O piso y' + (ny + E.desl.y) + ':x' + (nx + E.desl.x) + ' já tem mobis.'); return; }
    guardar();
    furniDoPiso(it.x, it.y).forEach(function (f) { f.location.x = nx; f.location.y = ny; });
    var k = it.x + ',' + it.y;
    if (E.pacote.nomes[k]) { E.pacote.nomes[nx + ',' + ny] = E.pacote.nomes[k]; delete E.pacote.nomes[k]; }
    mudou();
  }

  function alternarEscolhido(alvo) {
    guardar();
    var e = E.sel.w.e, i = e.items.indexOf(alvo.id);
    if (i >= 0) e.items.splice(i, 1); else e.items.push(alvo.id);
    if (e.items.length && e.furniSources && e.furniSources.length && e.furniSources[0] !== 100 && !/var/.test(E.sel.cls)) e.furniSources[0] = 100;
    mudou();
  }

  function renumerarMarcas() {
    var ordem = { mao: 0, conferir: 1, info: 2 };
    E.pacote.marcas.sort(function (a, b) { return (ordem[a.tipo] || 3) - (ordem[b.tipo] || 3) || (a.n || 0) - (b.n || 0); });
    E.pacote.marcas.forEach(function (m, i) { m.n = i + 1; });
  }

  // Friendly fields for the boxes whose settings are decoded; the rest get text, variable, delay and raw options.
  var DONOS_OP = [[0, 'mobi'], [1, 'usuário'], [-10, 'global'], [-20, 'contexto']];
  var SIM_NAO = [[1, 'sim'], [0, 'não']];
  // Where "has a value" sits in each variable box's options (as the printer writes them, verified in game).
  var TEM_VALOR = { wf_var_user: 1, wf_var_furni: 0, wf_var_context: 0 };
  var FORMS = {
    wf_act_change_var_val: [['var', 0, 'Variável'], ['op', 0, 'Dono', DONOS_OP], ['op', 1, 'Operação', OPS_LISTA], ['num', 4, 'Valor']],
    wf_cnd_var_val_match: [['var', 0, 'Variável'], ['op', 0, 'Dono', DONOS_OP], ['op', 1, 'É', Object.keys(CMP).map(function (k) { return [+k, CMP[k]]; })], ['num', 4, 'Valor']],
    wf_act_give_var: [['var', 0, 'Variável'], ['op', 0, 'Dono', DONOS_OP], ['num', 2, 'Valor inicial']],
    wf_act_remove_var: [['var', 0, 'Variável'], ['op', 0, 'Dono', DONOS_OP]],
    wf_cnd_has_var: [['var', 0, 'Variável'], ['op', 0, 'Dono', DONOS_OP]],
    wf_cnd_neg_has_var: [['var', 0, 'Variável'], ['op', 0, 'Dono', DONOS_OP]],
    wf_act_send_signal: [['sinal']], wf_act_neg_send_signal: [['sinal']],
    wf_xtra_text_output_variable: [['texto', 'Nome do campo $( )'], ['var', 0, 'Variável'], ['op', 1, 'Dono', DONOS_OP]],
    wf_var_user: [['nome'], ['op', 0, 'Guarda', [[0, 'enquanto está no quarto'], [10, 'permanente'], [11, 'permanente, compartilhado entre quartos']]], ['op', 1, 'Tem valor', SIM_NAO]],
    wf_var_room: [['nome'], ['op', 0, 'Guarda', [[1, 'enquanto o quarto está ativo'], [10, 'permanente'], [11, 'permanente, compartilhado entre quartos']]]],
    wf_var_furni: [['nome'], ['op', 1, 'Guarda', [[1, 'enquanto o quarto está ativo'], [10, 'permanente']]], ['op', 0, 'Tem valor', SIM_NAO]],
    wf_var_context: [['nome'], ['op', 0, 'Tem valor', SIM_NAO]],
    wf_var_pointer: [['nome'], ['var', 0, 'Contexto', 'wf_var_context']]
  };

  function variaveisDaCena(filtro) {
    return E.itens.filter(function (q) { return q.w && q.w.tipo === 'variables' && (!filtro || q.cls === filtro); })
      .map(function (q) { var vm = E.pacote.preset.wired.variables_map, n = q.w.e.config; return [tem(vm, n) ? vm[n] : null, n]; })
      .filter(function (v) { return v[0] != null; });
  }

  function select(attrs, opcoes, atual) {
    return '<select ' + attrs + '>' + opcoes.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(atual) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }

  function formulario(it) {
    var h = '<div class="form">', e = it.w ? it.w.e : null, o = e ? e.options || [] : [];
    h += '<label>Nome do stack</label><input data-campo="pilha" value="' + esc(nomePilha(it)) + '" placeholder="ex.: STACK 1 · PLANTAR">';
    if (e) {
      var ehVar = it.w.tipo === 'variables';
      camposDe(it).forEach(function (c) {
        if (!temCampo(c, e)) return;
        if (c[0] === 'oculto') h += '<label>Chaves da API</label><div class="sub">não ficam no visualizador: são geradas no jogo</div>';
        else if (c[0] === 'nome') h += '<label>Nome da variável</label><input data-campo="nome" value="' + esc(e.config) + '">';
        else if (c[0] === 'texto') h += '<label>' + esc(c[1]) + '</label><input data-campo="texto" value="' + esc(e.config) + '">';
        else if (c[0] === 'num') h += '<label>' + esc(c[2]) + '</label><input type="number" data-campo="opt" data-i="' + c[1] + '" value="' + esc(o[c[1]] || 0) + '">';
        else if (c[0] === 'op') {
          var ops = c[3].some(function (x) { return String(x[0]) === String(o[c[1]]); }) ? c[3] : c[3].concat([[o[c[1]], 'código ' + o[c[1]]]]);
          h += '<label>' + esc(c[2]) + '</label>' + select('data-campo="opt" data-i="' + c[1] + '"', ops, o[c[1]]);
        } else if (c[0] === 'bits') {
          h += '<label>' + esc(c[2]) + '</label><div class="bits">' + c[3].map(function (b) {
            return '<label><input type="checkbox" data-campo="bit" data-i="' + c[1] + '" data-b="' + b[0] + '"' +
              ((o[c[1]] >> b[0]) & 1 ? ' checked' : '') + '>' + esc(b[1]) + '</label>';
          }).join('') + '</div>';
        }
        else if (c[0] === 'grade') {
          var R = c[3], g = '';
          for (var gy = -R; gy <= R; gy++) for (var gx = -R; gx <= R; gx++) {
            var k = IDX_ESPIRAL[gx + ',' + gy];
            g += '<input type="checkbox" data-campo="piso" data-i="' + c[1] + '" data-k="' + k + '" title="' + nomePiso([gx, gy]) + '"' +
              (gx === 0 && gy === 0 ? ' class="centro"' : '') + (pisoLigado(o, c[1], k) ? ' checked' : '') + '>';
          }
          h += '<label class="largo">' + esc(c[2]) + ' <span class="sub">(x → direita, y ↓; o contorno é o centro)</span></label>' +
            '<div class="grade largo" style="grid-template-columns: repeat(' + (2 * R + 1) + ', 1fr)">' + g + '</div>';
        }
        else if (c[0] === 'var') {
          var vs = [['0', '— nenhuma —']].concat(variaveisDaCena(c[3]));
          Object.keys(VARS_INTERNAS).forEach(function (k) { if (!c[3]) vs.push([k, VARS_INTERNAS[k]]); });
          h += '<label>' + esc(c[2]) + '</label>' + select('data-campo="var" data-i="' + c[1] + '"', vs, (e.variableIds || [])[c[1]]);
        } else if (c[0] === 'sinal') {
          h += '<label>Enviar sinal</label>' + select('data-campo="sinal"', [['0', 'uma vez'], ['1', 'para cada mobi'], ['2', 'para cada usuário']], o[1] ? 2 : o[0] ? 1 : 0);
        }
      });
      if (it.w.tipo === 'effects') h += '<label>Atraso (× 0,5 s)</label><input type="number" min="0" data-campo="atraso" value="' + esc(e.delay || 0) + '">';
      if (!ehVar && ((e.furniSources || []).indexOf(100) >= 0 || e.items.length)) h += '<label>Mobis escolhidos</label><div>' + (e.items.length ? lista(e.items) + '<br>' : '<span class="sub">nenhum</span><br>') +
        '<button data-acao="escolher">' + (E.escolhendo ? 'Terminar' : 'Escolher no desenho') + '</button></div>';
    } else {
      if (it.glifo != null) {
        var cs = [];
        for (var d = 0; d <= 9; d++) cs.push(['num:' + d, 'número ' + d]);
        LETRAS_BC.forEach(function (l) { cs.push(['letra:' + l, 'letra ' + l.toUpperCase()]); });
        var atual = it.cls === 'bc_alpha1_num_recolorable' ? 'num:' + it.glifo : 'letra:' + it.glifo.toLowerCase();
        if (!cs.some(function (x) { return x[0] === atual; })) cs.push([atual, it.glifo]);
        h += '<label>Mostra</label>' + select('data-campo="caractere"', cs, atual);
      } else {
        h += '<label>Estado</label><input type="number" min="0" data-campo="estado" value="' + esc(it.f.state == null ? '' : it.f.state) + '" placeholder="sem estado">';
      }
      if (/_recolorable$/.test(it.cls)) {
        var rc = (E.pacote.preset.recolorables || []).find(function (r) { return r.furniId === it.id; });
        var hex = rc ? [rc.red, rc.green, rc.blue].map(function (n) { return ('0' + (+n).toString(16)).slice(-2); }).join('').toUpperCase() : '';
        var ps = [['', 'sem cor (padrão)']].concat(PALETA_BC.map(function (p) { return [p[0], p[1] + ' · #' + p[0]]; }));
        if (hex && !PALETA_BC.some(function (p) { return p[0] === hex; })) ps.push([hex, '#' + hex + ' (fora da paleta comprovada)']);
        h += '<label>Cor</label>' + select('data-campo="cor"', ps, hex);
      }
    }
    var m = E.marcaPorId[it.id], nota = (E.pacote.notas || {})[it.id] || '';
    h += '<label class="largo">Configuração / anotação (aparece para quem abrir)</label><textarea class="largo" data-campo="nota" placeholder="ex.: Operação Somar 1, alvo usuário acionador">' + esc(nota) + '</textarea>';
    h += '<label>Marca</label>' + select('data-campo="marca"', [['', 'nenhuma'], ['mao', 'vermelho · configurar à mão'], ['conferir', 'amarelo · conferir'], ['info', 'azul · informação']], m ? m.tipo : '');
    if (m) h += '<label class="largo">Texto da marca</label><textarea class="largo" data-campo="marca-texto">' + esc(m.texto) + '</textarea>';
    h += '</div><div class="botoes">' +
      '<button data-acao="sobe" title="Trocar com a caixa de cima">▲ Subir</button><button data-acao="desce" title="Trocar com a caixa de baixo">▼ Descer</button>' +
      '<button data-acao="girar">Girar</button>' +
      '<button data-acao="mx-">x−1</button><button data-acao="mx+">x+1</button><button data-acao="my-">y−1</button><button data-acao="my+">y+1</button>' +
      '<button data-acao="remover" class="perigo">Apagar</button></div>' +
      '<p class="sub">x±1 e y±1 movem o stack inteiro deste piso.</p>';
    return h;
  }

  function aplicarCampo(alvo) {
    var it = E.sel; if (!it) return;
    var c = alvo.dataset.campo, v = alvo.value, e = it.w ? it.w.e : null;
    guardar();
    if (c === 'pilha') { if (v.trim()) E.pacote.nomes[it.x + ',' + it.y] = v.trim(); else delete E.pacote.nomes[it.x + ',' + it.y]; }
    else if (c === 'nome') {
      v = v.trim().replace(/\s+/g, '_');
      var vm = E.pacote.preset.wired.variables_map;
      if (!v || (v !== e.config && vm[v] !== undefined)) { alert('Esse nome está vazio ou já é usado por outra variável.'); E.historico.pop(); painelSel(); return; }
      var vid = vm[e.config]; delete vm[e.config]; vm[v] = vid; e.config = v;
    }
    else if (c === 'texto') e.config = v;
    else if (c === 'opt') {
      e.options[+alvo.dataset.i] = parseInt(v, 10) || 0;
      if (it.cls === 'wf_xtra_varfx_hp' && e.options.length > 9) {
        var iHp = +alvo.dataset.i, vHp = e.options[iHp];
        if (iHp === 6 && HP_ESTILO_VISUAL[vHp] != null) e.options[9] = HP_ESTILO_VISUAL[vHp];
        if (iHp === 9) Object.keys(HP_ESTILO_VISUAL).forEach(function (k) { if (HP_ESTILO_VISUAL[k] === vHp) e.options[6] = +k; });
      }
    }
    else if (c === 'bit') { var bi = +alvo.dataset.i, bm = 1 << +alvo.dataset.b; e.options[bi] = alvo.checked ? (e.options[bi] | bm) : (e.options[bi] & ~bm); }
    else if (c === 'piso') {
      var pk = +alvo.dataset.k, pi = +alvo.dataset.i + (pk >> 5), pm = 1 << (pk & 31);
      while (e.options.length <= pi) e.options.push(0);
      e.options[pi] = alvo.checked ? (e.options[pi] | pm) : (e.options[pi] & ~pm);
    }
    else if (c === 'var') { e.variableIds[+alvo.dataset.i] = v; }
    else if (c === 'sinal') { e.options[0] = v === '1' ? 1 : 0; e.options[1] = v === '2' ? 1 : 0; e.userSources = [0]; }
    else if (c === 'atraso') e.delay = Math.max(0, parseInt(v, 10) || 0);
    else if (c === 'opcoes') e.options = v.split(/[,\s]+/).filter(Boolean).map(function (x) { return parseInt(x, 10) || 0; });
    else if (c === 'nota') { if (v.trim()) E.pacote.notas[it.id] = v; else delete E.pacote.notas[it.id]; }
    else if (c === 'marca') {
      var lst = E.pacote.marcas, i = lst.findIndex(function (m) { return m.id === it.id; });
      if (!v) { if (i >= 0) lst.splice(i, 1); }
      else if (i >= 0) lst[i].tipo = v;
      else lst.push({ id: it.id, tipo: v, texto: '', n: 999 });
      renumerarMarcas();
    }
    else if (c === 'marca-texto') { var mm = E.pacote.marcas.find(function (m) { return m.id === it.id; }); if (mm) mm.texto = v; }
    else if (c === 'caractere') {     // the number block takes the digit as its state; a letter is its own class
      var pr = E.pacote.preset, partes = v.split(':');
      var novaCls = partes[0] === 'num' ? 'bc_alpha1_num_recolorable' : 'bc_alpha1_' + partes[1] + '_recolorable';
      if (novaCls !== it.f.className) {
        var n = pr.furni.filter(function (f) { return f.className === novaCls; }).length;
        it.f.className = novaCls; it.f.name = novaCls + '[' + n + ']';
      }
      it.f.state = partes[0] === 'num' ? partes[1] : '0';
    }
    else if (c === 'estado') { if (v === '') delete it.f.state; else it.f.state = String(Math.max(0, parseInt(v, 10) || 0)); }
    else if (c === 'cor') {
      var rcs = E.pacote.preset.recolorables = (E.pacote.preset.recolorables || []).filter(function (r) { return r.furniId !== it.id; });
      if (v) rcs.push({ red: String(parseInt(v.slice(0, 2), 16)), green: String(parseInt(v.slice(2, 4), 16)), blue: String(parseInt(v.slice(4, 6), 16)), furniId: it.id });
    }
    mudou();
  }

  function acao(a) {
    var it = E.sel; if (!it) return;
    if (a === 'remover') remover(it);
    else if (a === 'sobe') moverNaPilha(it, 1);
    else if (a === 'desce') moverNaPilha(it, -1);
    else if (a === 'girar') { guardar(); it.f.rotation = proximaDir(it.cls, it.f.rotation); mudou(); }
    else if (a === 'escolher') { E.escolhendo = !E.escolhendo; E.ferramenta = null; avisoEdicao(); painelSel(); paleta(); }
    else if (a[0] === 'm') moverPilha(it, a[1] === 'x' ? (a[2] === '+' ? 1 : -1) : 0, a[1] === 'y' ? (a[2] === '+' ? 1 : -1) : 0);
  }

  /* ---------- saving ---------- */
  function baixar(nome, texto) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
    a.download = nome; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function nomeArquivo() { return ((E.pacote && E.pacote.titulo) || 'wired').replace(/[<>:"\/\\|?*]+/g, '').trim() || 'wired'; }

  function presetLimpo() {   // what G-Presets expects: furni ids 1..n, every wired list present
    var pr = semSegredos(E.pacote).pac.preset, novo = {};   // a copy, without the Web API box's settings
    // the corner of what is there becomes the tile where :ip is given (an :ep export carries room coordinates)
    var mx = 0, my = 0;
    if (pr.furni.length) {
      mx = Math.min.apply(null, pr.furni.map(function (f) { return f.location.x; }));
      my = Math.min.apply(null, pr.furni.map(function (f) { return f.location.y; }));
    }
    pr.furni.forEach(function (f) { f.location.x -= mx; f.location.y -= my; });
    pr.furni.sort(function (a, b) { return a.id - b.id; }).forEach(function (f, i) { novo[f.id] = i + 1; f.id = i + 1; });
    var troca = function (id) { return novo[id] || id; };
    Object.keys(TIPOS).forEach(function (k) {
      pr.wired[k] = (pr.wired[k] || []).filter(function (e) { return novo[e.wiredId]; });
      pr.wired[k].forEach(function (e) {
        e.wiredId = troca(e.wiredId);
        e.items = (e.items || []).filter(function (i) { return novo[i]; }).map(troca);
        e.secondItems = (e.secondItems || []).filter(function (i) { return novo[i]; }).map(troca);
      });
    });
    pr.recolorables = (pr.recolorables || []).filter(function (r) { return novo[r.furniId]; }).map(function (r) { r.furniId = troca(r.furniId); return r; });
    pr.wired.effects.forEach(function (e) { if (e.delay == null) e.delay = 0; });
    pr.wired.conditions.forEach(function (e) { if (e.quantifier == null) e.quantifier = 0; });
    pr.wired.selectors.forEach(function (e) { if (e.filter == null) e.filter = false; if (e.inverse == null) e.inverse = false; });
    return pr;
  }

  function mostrarRascunho() {
    var tem = false;
    try { tem = !!localStorage.getItem('vw:rascunho'); } catch (e) { /* no storage */ }
    $('bt-rascunho').hidden = !tem;
  }

  /* ---------- share link: the whole package inside the link ---------- */
  // The package travels in the part after "#", which the browser never sends to the server: nothing is stored anywhere.
  // Format w1: compact JSON (furni as arrays, wired entries without their empty or default fields), deflate-raw
  // compressed, base64url. expandir() puts back every field compactar() left out.
  var LISTAS_W = ['options', 'items', 'secondItems', 'furniSources', 'userSources', 'variableIds'];
  var LIMITE_LINK = 20 * 1024 * 1024;   // most a link may unpack to, against a link made to fill the memory

  function compactar(pac) {
    var pr = pac.preset, out = {}, w = {};
    Object.keys(pac).forEach(function (k) { if (k !== 'preset') out[k] = pac[k]; });
    var f = pr.furni.map(function (x) {
      var r = [x.id, x.className, x.location.x, x.location.y, x.location.z, x.rotation || 0], resto = {};
      Object.keys(x).forEach(function (k) { if (['id', 'className', 'location', 'rotation', 'name'].indexOf(k) < 0) resto[k] = x[k]; });
      if (x.name != null) {   // G-Presets names furni "class[n]": keep only n
        var m = /^(.*)\[(\d+)\]$/.exec(x.name);
        if (m && m[1] === x.className) r.push(+m[2]); else resto.name = x.name;
      } else r.push(null);
      if (Object.keys(resto).length) r.push(resto);
      return r;
    });
    Object.keys(pr.wired).forEach(function (k) {
      var l = pr.wired[k];
      if (!Array.isArray(l)) { if (Object.keys(l || {}).length) w[k] = l; return; }
      if (!l.length) return;
      w[k] = l.map(function (e) {
        var o = {};
        Object.keys(e).forEach(function (c) {
          var v = e[c];
          if (LISTAS_W.indexOf(c) >= 0 && Array.isArray(v) && !v.length) return;
          if (c === 'config' && v === '') return;
          if ((c === 'delay' || c === 'quantifier') && v === 0) return;
          if ((c === 'filter' || c === 'inverse') && v === false) return;
          o[c] = v;
        });
        return o;
      });
    });
    out.preset = { f: f, w: w };
    if (pr.recolorables && pr.recolorables.length) out.preset.r = pr.recolorables;
    if (pr.bindings && pr.bindings.length) out.preset.b = pr.bindings;
    return out;
  }

  function expandir(c) {
    if (!ehObj(c)) recusar('o link', 'um pacote');
    var pac = {}, cp = ehObj(c.preset) ? c.preset : {};
    Object.keys(c).forEach(function (k) { if (k !== 'preset') pac[k] = c[k]; });
    // same key order as G-Presets writes, so a preset downloaded from a link is the same file as the original
    var furni = (cp.f || []).map(function (r) {
      var f = { rotation: r[5] || 0 }, resto = r[r.length - 1];
      if (typeof r[6] === 'number') f.name = r[1] + '[' + r[6] + ']';
      if (r.length > 6 && resto && typeof resto === 'object' && resto.name != null) f.name = resto.name;
      f.className = r[1]; f.location = { x: r[2], y: r[3], z: r[4] }; f.id = r[0];
      if (r.length > 6 && resto && typeof resto === 'object') Object.keys(resto).forEach(function (k) { if (k !== 'name') f[k] = resto[k]; });
      return f;
    });
    var ORDEM_W = ['options', 'config', 'items', 'secondItems', 'furniSources', 'userSources', 'variableIds'];
    var wired = {};
    ['triggers', 'conditions', 'effects', 'addons', 'selectors', 'variables'].forEach(function (k) {
      wired[k] = ((cp.w || {})[k] || []).map(function (e) {
        var o = {};
        ORDEM_W.forEach(function (c) { o[c] = e[c] != null ? e[c] : c === 'config' ? '' : []; });
        Object.keys(e).forEach(function (c) { if (c !== 'wiredId' && !(c in o)) o[c] = e[c]; });
        if (k === 'effects' && o.delay == null) o.delay = 0;
        if (k === 'conditions' && o.quantifier == null) o.quantifier = 0;
        if (k === 'selectors') { if (o.filter == null) o.filter = false; if (o.inverse == null) o.inverse = false; }
        if (e.wiredId != null) o.wiredId = e.wiredId;
        return o;
      });
    });
    Object.keys(cp.w || {}).forEach(function (k) { if (!wired[k]) wired[k] = cp.w[k]; });
    wired.variables_map = wired.variables_map || {};
    pac.preset = { recolorables: cp.r || [], wired: wired, bindings: cp.b || [], furni: furni };
    return pac;
  }

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function deb64url(t) {
    var s = atob(t.replace(/-/g, '+').replace(/_/g, '/')), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function passar(bytes, stream) {   // bytes through a (de)compression stream, stopping past LIMITE_LINK
    var leitor = new Blob([bytes]).stream().pipeThrough(stream).getReader(), partes = [], total = 0;
    return (function ler() {
      return leitor.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(total), p = 0;
          partes.forEach(function (x) { out.set(x, p); p += x.length; });
          return out;
        }
        total += r.value.length;
        if (total > LIMITE_LINK) { leitor.cancel(); var g = new Error('o conteúdo do link é grande demais'); g.nosso = true; throw g; }
        partes.push(r.value);
        return ler();
      });
    })();
  }

  function baseDoLink() { return location.href.split('#')[0].split('?')[0]; }

  /* Short links: the site may have a small service (servidor/links.py) that keeps the w1 text and gives an id, so
     "#s=<id>" opens the same preset. index.html says where it is; a one-file view or a copy without it has none. */
  var RE_CURTO = /^[A-Za-z0-9]{10,16}$/;
  function apiLinks() {
    var m = document.querySelector('meta[name="vw-links"]');
    if (!m || !m.content || !/^https?:$/.test(location.protocol)) return null;
    try { var u = new URL(m.content, baseDoLink()); return u.origin === location.origin ? u.href : null; } catch (e) { return null; }
  }
  function erroNosso(txt) { var e = new Error(txt); e.nosso = true; return e; }
  var MOTIVOS = { devagar: 'foram muitos links em pouco tempo, tente de novo em um minuto', grande: 'este preset é grande demais para um link curto',
    cheio: 'o site está sem espaço para links novos', chaves: 'o preset ainda leva as chaves da API', origem: 'o site recusou o pedido' };
  function encurtar() {
    var api = apiLinks(), bt = $('bt-encurtar'), w1 = E.w1;
    if (!api || !w1) return;
    bt.disabled = true; bt.textContent = 'Encurtando…';
    fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Requested-With': 'visualizador' }, body: w1 })
      .then(function (r) { return r.text().then(function (t) { var j; try { j = lerJSON(t); } catch (e) { j = null; } return { status: r.status, j: ehObj(j) ? j : {} }; }); },
            function () { throw erroNosso('o site não respondeu'); })
      .then(function (r) {
        if ((r.status !== 200 && r.status !== 201) || typeof r.j.id !== 'string' || !RE_CURTO.test(r.j.id))
          throw erroNosso(tem(MOTIVOS, r.j.erro) ? MOTIVOS[r.j.erro] : 'o site respondeu com o erro ' + r.status);
        if (E.w1 !== w1) return;   // another link was generated meanwhile
        var url = baseDoLink() + '#s=' + r.j.id;
        $('link-url').value = url; $('curto').hidden = true; $('bt-copiar').textContent = 'Copiar link';
        $('link-info').textContent = 'Link curto: ' + url.length + ' caracteres. O preset ficou guardado neste site.' +
          (E.apiTirada ? ' As chaves da API que estavam no arquivo aberto não entram no link.' : '');
        $('link-url').select();
      })
      .catch(function (e) {
        bt.disabled = false; bt.textContent = 'Encurtar link';
        $('link-info').textContent = 'Não consegui encurtar: ' + (e.nosso ? e.message : 'erro inesperado') + '. O link longo acima continua valendo.';
      });
  }
  function buscarCurto(id) {
    var api = apiLinks();
    if (!api) return Promise.reject(erroNosso('links curtos só abrem no site do visualizador'));
    return fetch(api + '/' + id).then(function (r) {
      if (r.status === 404) throw erroNosso('esse link curto não existe mais');
      if (r.status === 429) throw erroNosso('foram muitos links abertos em pouco tempo, tente de novo em um minuto');
      if (!r.ok) throw erroNosso('o site respondeu com o erro ' + r.status);
      return r.text();
    }, function () { throw erroNosso('o site não respondeu'); }).then(function (t) {
      var j; try { j = lerJSON(t); } catch (e) { j = null; }
      if (!ehObj(j) || typeof j.w1 !== 'string' || !/^[A-Za-z0-9_-]+$/.test(j.w1)) throw erroNosso('o site respondeu algo inesperado');
      return j.w1;
    });
  }
  function gerarLink() {
    if (typeof CompressionStream === 'undefined') return Promise.reject(new Error('este navegador não gera links (falta CompressionStream)'));
    var fora = semSegredos(E.pacote), texto = JSON.stringify(compactar(fora.pac));
    E.apiTirada = fora.tirados || (E.apiTinha && Object.keys(E.apiTinha).length);
    return passar(new TextEncoder().encode(texto), new CompressionStream('deflate-raw')).then(function (z) {
      E.w1 = b64url(z);
      return baseDoLink() + '#w1=' + E.w1;
    });
  }
  function lerLink(hash) {
    var c = /^#s=([A-Za-z0-9]+)$/.exec(hash || '');
    if (c) {
      if (!RE_CURTO.test(c[1])) return Promise.reject(new Error('o link está incompleto ou foi alterado'));
      return buscarCurto(c[1]).then(function (w1) { return lerLink('#w1=' + w1); });
    }
    var m = /^#w1=([A-Za-z0-9_-]+)$/.exec(hash || '');
    if (!m) return null;
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('este navegador não abre links do visualizador'));
    return Promise.resolve().then(function () {
      return passar(deb64url(m[1]), new DecompressionStream('deflate-raw'));
    }).then(function (b) {
      return expandir(lerJSON(new TextDecoder().decode(b)));
    }).catch(function (e) {   // a cut or changed link fails inside the browser's decompressor, in its own words
      throw e.nosso ? e : new Error('o link está incompleto ou foi alterado');
    });
  }
  function abrirDoLink() {
    var p = lerLink(location.hash);
    if (!p) return false;
    p.then(function (pac) { abrirPacote(pac); E.doLink = true; })
      .catch(function (e) { aviso('Esse link não abriu: ' + e.message + '. Confira se ele foi copiado inteiro.'); });
    return true;
  }

  function compartilhar() {
    var caixa = $('menu-link');
    $('menu-exportar').hidden = true;
    if (!caixa.hidden) { caixa.hidden = true; return; }
    if (!E.pacote) return;
    caixa.hidden = false;
    $('link-url').value = 'gerando…'; $('link-info').textContent = ''; $('bt-copiar').textContent = 'Copiar link';
    E.w1 = null; $('curto').hidden = true; $('bt-encurtar').disabled = false; $('bt-encurtar').textContent = 'Encurtar link';
    gerarLink().then(function (url) {
      $('link-url').value = url;
      var n = url.length, avisos = [n.toLocaleString('pt-BR') + ' caracteres. Com este link, nada fica guardado em servidor.'];
      if (E.apiTirada) avisos.push('As chaves da API que estavam no arquivo aberto não entram no link.');
      if (location.protocol === 'file:') avisos.push('Este link só abre neste computador: o visualizador ainda não está publicado num site.');
      if (n > 4000) avisos.push('O Discord não aceita mensagens com mais de 2.000 caracteres (4.000 com Nitro): mande por outro lugar ou mande o pacote (.json).');
      else if (n > 2000) avisos.push('Passa de 2.000 caracteres: no Discord, só cabe numa mensagem com Nitro.');
      $('link-info').textContent = avisos.join(' ');
      $('curto').hidden = !apiLinks();
      $('link-url').select();
    }).catch(function (e) { $('link-url').value = ''; $('link-info').textContent = 'Não consegui gerar o link: ' + e.message; });
  }

  /* ---------- search ---------- */
  var listaAchados = [], posAchado = -1;
  function buscar(q) {
    q = q.trim().toLowerCase();
    if (!q || !E.pacote) { E.achados = null; $('busca-n').textContent = ''; E.sujo = true; return; }
    listaAchados = E.itens.filter(function (it) {
      if (it.cls.toLowerCase().indexOf(q) >= 0 || nomeIt(it).toLowerCase().indexOf(q) >= 0) return true;
      if ((nomePilha(it) || '').toLowerCase().indexOf(q) >= 0) return true;
      if (it.w) {
        if ((it.w.e.config || '').toLowerCase().indexOf(q) >= 0) return true;
        if ((it.w.e.variableIds || []).some(function (v) { return (nomeVar(v) || '').toLowerCase().indexOf(q) >= 0; })) return true;
      }
      return false;
    });
    E.achados = new Set(listaAchados.map(function (it) { return it.id; }));
    $('busca-n').textContent = listaAchados.length;
    posAchado = -1;
    E.sujo = true;
  }

  /* ---------- helpers and events ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function salvarFeitos() {
    try { localStorage.setItem('vw:feitos:' + (E.pacote.titulo || ''), JSON.stringify(E.feitos)); } catch (e) { /* private mode */ }
  }

  $('painel').addEventListener('click', function (ev) {
    var t = ev.target;
    if (t.dataset && t.dataset.feito) { E.feitos[t.dataset.feito] = t.checked; salvarFeitos(); aplicarFiltro(); painel(); return; }
    if (/^(INPUT|LABEL|SELECT|TEXTAREA|OPTION)$/.test(t.tagName)) return;
    var ac = t.closest('[data-acao]');
    if (ac) { acao(ac.dataset.acao); return; }
    var b = t.closest('[data-passo]');
    if (b) { var v = b.dataset.passo; if (v === 'todos') { E.foco = null; aplicarFiltro(); ajustar(); } else irPasso(E.passo + (+v)); return; }
    var alvo = t.closest('[data-id]');
    if (alvo) selecionar(E.porId[+alvo.dataset.id], true);
  });
  $('painel').addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.dataset.campo) aplicarCampo(t);
    else if (t.dataset.proj) { guardar(); E.pacote[t.dataset.proj] = t.value; mudou(); }
  });
  $('paleta').addEventListener('click', function (ev) {
    var ab = ev.target.closest('[data-aba]');
    if (ab) { E.aba = ab.dataset.aba; abas(); if (E.aba === 'mobis') $('mobis-busca').focus(); return; }
    var mb = ev.target.closest('[data-base]');
    if (mb && E.catM && E.catM.porBase[mb.dataset.base]) { escolherMobi(E.catM.porBase[mb.dataset.base], +mb.dataset.n || 0); return; }
    var vr = ev.target.closest('[data-var]');
    if (vr && E.mSel) { escolherMobi(E.mSel, +vr.dataset.var || 0, true); return; }
    var mm = ev.target.closest('[data-m]');
    if (mm) {
      var q = mm.dataset.m;
      if (q === 'mais') { E.mMax += 60; mobisLista(); }
      else if (q === 'recarregar') { E.catEstado = null; carregarCatalogo(); }
      else if (q === 'girar' && E.ferramenta) { E.rotFer = proximaDir(E.ferramenta, rotacaoInicial(E.ferramenta)); mobisDetalhe(); E.sujo = true; }
      else if (q === 'soltar') { E.ferramenta = null; E.alvo = null; mobisMarcar(); avisoEdicao(); E.sujo = true; }
      return;
    }
    var c = ev.target.closest('[data-cat]');
    if (c) { E.cat = c.dataset.cat; $('paleta-busca').value = ''; paleta(); return; }
    var i = ev.target.closest('[data-cls]');
    if (i) { E.movendo = null; document.body.classList.remove('movendo'); E.ferramenta = E.ferramenta === i.dataset.cls ? null : i.dataset.cls; E.escolhendo = false; E.mSel = null; paleta(); avisoEdicao(); E.sujo = true; }
  });
  $('paleta-busca').addEventListener('input', paleta);
  var tBuscaM = null;
  if ($('mobis-busca')) $('mobis-busca').addEventListener('input', function () {
    clearTimeout(tBuscaM);
    tBuscaM = setTimeout(function () { E.mMax = 60; $('mobis-grade').scrollTop = 0; mobisLista(); }, 90);
  });
  if ($('mobis-cat')) $('mobis-cat').addEventListener('change', function () { E.mMax = 60; $('mobis-grade').scrollTop = 0; mobisLista(); });
  if ($('mobis-bc')) $('mobis-bc').addEventListener('click', function () {
    E.mBc = !E.mBc; this.classList.toggle('ativo', E.mBc); this.setAttribute('aria-pressed', E.mBc);
    E.mMax = 60; $('mobis-grade').scrollTop = 0; mobisLista();
  });
  // an icon Habbo does not have, and the service could not make: an empty tile instead of a broken picture
  $('paleta').addEventListener('error', function (ev) { if (ev.target.tagName === 'IMG') ev.target.classList.add('sem'); }, true);
  $('busca').addEventListener('input', function () { buscar(this.value); });
  $('busca').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && listaAchados.length) { posAchado = (posAchado + 1) % listaAchados.length; selecionar(listaAchados[posAchado], true); }
  });
  // index.html and this script must be the same version: a browser that kept an old index.html in its cache lacks
  // the newer buttons. Say so instead of failing half way.
  var faltando = ['bt-compartilhar', 'menu-link', 'op-area', 'toast', 'bt-escolher', 'bt-inicio', 'bt-encurtar', 'mobis-grade', 'carregando'].filter(function (id) { return !$(id); });
  if (faltando.length) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="margin:0;padding:8px 12px;background:#5a1d1d;color:#fff">' +
      'Esta página está desatualizada no cache do navegador. Aperte Ctrl+F5 para carregar a versão nova.</p>');
    return;
  }
  $('bt-abrir').onclick = function () { $('arquivo').click(); };
  $('bt-escolher').onclick = function () { $('arquivo').click(); };
  $('bt-inicio').href = baseDoLink();   // a middle click opens a fresh start screen
  $('bt-inicio').onclick = function (ev) { ev.preventDefault(); fechar(); };
  $('toast-x').onclick = function () { $('toast').hidden = true; };
  $('bt-novo').onclick = function () { if (!E.pacote || confirm('Começar um stack novo? O que não foi salvo some.')) novoProjeto(); };
  $('bt-comecar').onclick = novoProjeto;
  $('bt-rascunho').onclick = function () { try { abrirPacote(lerJSON(localStorage.getItem('vw:rascunho'))); editar(true); } catch (e) { aviso('O rascunho não abriu.'); } };
  $('bt-editar').onclick = function () { editar(!E.editando); };
  $('bt-desfazer').onclick = desfazer;
  $('bt-exportar').onclick = function (ev) { ev.stopPropagation(); $('menu-link').hidden = true; $('menu-exportar').hidden = !$('menu-exportar').hidden; };
  document.addEventListener('click', function (ev) {
    if (!ev.target.closest('.exportar')) $('menu-exportar').hidden = true;
    if (!ev.target.closest('.compartilhar')) $('menu-link').hidden = true;
  });
  $('bt-compartilhar').onclick = function (ev) { ev.stopPropagation(); compartilhar(); };
  $('bt-copiar').onclick = function () {
    var u = $('link-url').value;
    if (!/^(https?|file):/.test(u)) return;
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { $('bt-copiar').textContent = 'Copiado'; },
      function () { $('link-url').select(); document.execCommand('copy'); $('bt-copiar').textContent = 'Copiado'; });
  };
  window.addEventListener('hashchange', function () { if (/^#(w1|s)=/.test(location.hash)) abrirDoLink(); });
  $('bt-encurtar').onclick = encurtar;
  $('bt-pacote').onclick = function () { $('menu-exportar').hidden = true; if (E.pacote) baixar(nomeArquivo() + '.pacote.json', JSON.stringify(semSegredos(E.pacote).pac, null, 1)); };
  $('bt-preset').onclick = function () { $('menu-exportar').hidden = true; if (E.pacote) baixar(nomeArquivo() + '.json', JSON.stringify(presetLimpo(), null, 4)); };
  $('arquivo').onchange = function () { if (this.files[0]) lerArquivo(this.files[0]); this.value = ''; };
  $('bt-png').onclick = function () {
    $('menu-exportar').hidden = true;
    if (!E.pacote) return;
    tela.toBlob(function (b) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(b);
      a.download = nomeArquivo() + '.png'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
  };
  document.querySelectorAll('#zoom button').forEach(function (b) {
    b.onclick = function () {
      var r = tela.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (b.dataset.z === '+') zoomEm(1.25, cx, cy); else if (b.dataset.z === '-') zoomEm(0.8, cx, cy); else ajustar();
    };
  });
  $('op-espaco').oninput = function () { E.espaco = +this.value; E.sujo = true; };
  $('op-fx').oninput = function () { E.fx = +this.value; E.sujo = true; };
  $('op-fy').oninput = function () { E.fy = +this.value; E.sujo = true; };
  $('op-area').onchange = function () { E.area = +this.value; E.sujo = true; };
  $('op-rotulos').onchange = function () { E.rotulos = this.checked; E.sujo = true; };
  $('op-coords').onchange = function () { E.coords = this.checked; E.sujo = true; };
  $('op-chao').onchange = function () { E.chao = this.checked; E.sujo = true; };
  $('op-marcados').onchange = function () { E.soMarcados = this.checked; aplicarFiltro(); };
  function mudarOrigem() { E.desl = { x: +$('op-ox').value || 0, y: +$('op-oy').value || 0 }; if (E.pacote) { E.pacote.deslocamento = E.desl; painel(); } E.sujo = true; }
  $('op-ox').onchange = mudarOrigem; $('op-oy').onchange = mudarOrigem;
  function atualizarTecla(ev) {   // Ctrl or Alt held while editing: the canvas shows what a click would do
    var t = !E.editando ? null : (ev.ctrlKey || ev.metaKey) ? 'ctrl' : ev.altKey ? 'alt' : null;
    if (t === E.tecla) return;
    E.tecla = t; E.sujo = true;
    document.body.classList.toggle('tecla-alt', t === 'alt'); document.body.classList.toggle('tecla-ctrl', t === 'ctrl');
  }
  window.addEventListener('keyup', function (ev) {
    atualizarTecla(ev);
    if (ev.key === 'Alt' && E.editando) ev.preventDefault();   // or the browser's own menu takes the focus
  });
  window.addEventListener('blur', function () { atualizarTecla({}); });
  window.addEventListener('keydown', function (ev) {
    var campo = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName);
    atualizarTecla(ev);
    if (ev.key === 'Alt' && E.editando && !campo) { ev.preventDefault(); return; }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && E.editando && !campo) { ev.preventDefault(); desfazer(); return; }
    if (campo) return;
    if (ev.key === 'Escape') {
      if (E.movendo != null) largar();
      else if (E.ferramenta) { E.ferramenta = null; E.alvo = null; paleta(); }
      else if (E.escolhendo) { E.escolhendo = false; painelSel(); }
      else selecionar(null);
      avisoEdicao(); E.sujo = true;
    }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && E.editando && E.sel) { ev.preventDefault(); remover(E.sel); }
    if (E.pacote && E.pacote.passos && !E.editando && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) irPasso(E.passo + (ev.key === 'ArrowRight' ? 1 : -1));
  });
  var palco = $('palco');
  ['dragenter', 'dragover'].forEach(function (n) { palco.addEventListener(n, function (ev) { ev.preventDefault(); $('vazio').classList.add('solta'); }); });
  ['dragleave', 'drop'].forEach(function (n) { palco.addEventListener(n, function (ev) { ev.preventDefault(); $('vazio').classList.remove('solta'); }); });
  palco.addEventListener('drop', function (ev) { var f = ev.dataTransfer.files[0]; if (f) lerArquivo(f); });
  window.addEventListener('resize', redimensionar);

  redimensionar();
  requestAnimationFrame(laco);
  iniciar();
  window.VW = E;   // for debugging in the browser console
})();
