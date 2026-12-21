// Runs the viewer's own validation (the block cut out of web/visualizador.js) over real presets, which must pass
// unchanged, and over presets broken on purpose, which must all be refused. Run it after any change to validar():
//
//     node visualizador/ferramentas/testar_validacao.js [preset.json ...]      (default: web/exemplos/*.json)
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', 'web');
const src = fs.readFileSync(path.join(WEB, 'visualizador.js'), 'utf8');
const arquivos = process.argv.length > 2 ? process.argv.slice(2)
  : fs.readdirSync(path.join(WEB, 'exemplos')).filter(f => f.endsWith('.json')).map(f => path.join(WEB, 'exemplos', f));
const a = src.indexOf('/* ---------- what comes from outside ---------- */'), b = src.indexOf('function lerFeitos');
const CORES = { mao: 1, conferir: 1, info: 1, ok: 1 };
const mod = new Function('CORES', src.slice(a, b) + '\nreturn { validar: validar, lerJSON: lerJSON, LIM: LIM };')(CORES);
let ok = 0, falhas = [];
for (const f of arquivos) {
  if (!fs.existsSync(f)) continue;
  try {
    let d = mod.lerJSON(fs.readFileSync(f, 'utf8'));
    if (!(d.formato && d.preset)) { if (!(d.furni && d.wired)) continue; d = { formato: 'x', titulo: path.basename(f), preset: d }; }
    const antes = JSON.stringify(d); mod.validar(d);
    if (JSON.stringify(d) !== antes) falhas.push(path.basename(f) + ': a validação mudou o conteúdo');
    ok++;
  } catch (e) { falhas.push(path.basename(f) + ': ' + e.message); }
}
console.log('presets reais aceitos sem mudança:', ok, '| recusados:', falhas.length); falhas.forEach(x => console.log('  ', x));
// broken on purpose: each one must be refused
const base = () => ({ formato: 'x', preset: { furni: [{ id: 1, className: 'wf_act_show_message', location: { x: 0, y: 0, z: 0 }, rotation: 0 }],
  wired: { effects: [{ wiredId: 1, options: [0], config: '', items: [], secondItems: [], furniSources: [], userSources: [], variableIds: [] }] } } });
const H = '<img src=x onerror=alert(1)>';
const casos = {
  'location.x com HTML': p => p.preset.furni[0].location.x = H,
  'location.x gigante': p => p.preset.furni[0].location.x = 1e9,
  'id com HTML': p => p.preset.furni[0].id = H,
  'id repetido': p => p.preset.furni.push(JSON.parse(JSON.stringify(p.preset.furni[0]))),
  'className com HTML': p => p.preset.furni[0].className = H,
  'className "constructor"': p => p.preset.furni[0].className = 'constructor',
  'className "__proto__"': p => p.preset.furni[0].className = '__proto__',
  'rotation 99': p => p.preset.furni[0].rotation = 99,
  'state objeto': p => p.preset.furni[0].state = { a: 1 },
  'options com HTML': p => p.preset.wired.effects[0].options = [H],
  'options não é lista': p => p.preset.wired.effects[0].options = 'abc',
  'items com HTML': p => p.preset.wired.effects[0].items = [H],
  'userSources com HTML': p => p.preset.wired.effects[0].userSources = [H],
  'variableIds com HTML': p => p.preset.wired.effects[0].variableIds = [H],
  'delay com HTML': p => p.preset.wired.effects[0].delay = H,
  'config número': p => p.preset.wired.effects[0].config = 5,
  'config enorme': p => p.preset.wired.effects[0].config = 'a'.repeat(20000),
  'recolorables com HTML': p => p.preset.recolorables = [{ furniId: 1, red: '0);">' + H, green: '0', blue: '0' }],
  'variables_map com HTML': p => p.preset.wired.variables_map = { a: H },
  'marca.tipo com HTML': p => p.marcas = [{ id: 1, tipo: 'info">' + H }],
  'marca.n com HTML': p => p.marcas = [{ id: 1, n: H }],
  'deslocamento com HTML': p => p.deslocamento = { x: H, y: 1 },
  'titulo objeto': p => p.titulo = { toString: 1 },
  'nomes com chave estranha': p => p.nomes = { 'constructor': 'x' },
  'notas com chave estranha': p => p.notas = { '<b>': 'x' },
  'passos não é lista': p => p.passos = 'abc',
  'area gigante': p => p.area = { w: 1e7, h: 1e7 },
  'furni demais': p => { for (let i = 2; i < 20100; i++) p.preset.furni.push({ id: i, className: 'a', location: { x: 0, y: 0, z: 0 } }); },
  'preset não é objeto': p => p.preset = [1, 2],
};
let passou = 0, furou = [];
for (const [nome, estraga] of Object.entries(casos)) { const p = base(); estraga(p); try { mod.validar(p); furou.push(nome); } catch (e) { if (e.nosso) passou++; else furou.push(nome + ' (erro inesperado: ' + e.message + ')'); } }
try { mod.validar(base()); } catch (e) { furou.push('o preset bom foi recusado: ' + e.message); }
try { mod.lerJSON('{"a":{"__proto__":{"x":1}}}'); furou.push('__proto__ aceito'); } catch (e) { passou++; }
console.log('casos quebrados recusados:', passou, 'de', Object.keys(casos).length + 1, '| passaram:', furou.length); furou.forEach(x => console.log('  ', x));

// the Web API box: an :ep export holds "<read key><tab><write key>" in its settings; nothing of it may stay
const c1 = src.indexOf('function tirarChaves'), c2 = src.indexOf('function presetVazio');
const E = {}, ehObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const seg = new Function('E', 'CLS_API', 'ehObj', src.slice(c1, c2) + '\nreturn { tirarChaves: tirarChaves, semSegredos: semSegredos };')(E, 'wf_xtra_var_web_api', ehObj);
const comChave = lista => { const p = base(); p.preset.furni.push({ id: 2, className: 'wf_xtra_var_web_api', location: { x: 1, y: 0, z: 0 }, rotation: 0 });
  p.preset.wired[lista] = [{ wiredId: 2, options: [0], config: 'CHAVE-FALSA-LEITURA\tCHAVE-FALSA-ESCRITA' }]; return p; };
let vazou = [];
for (const lista of ['addons', 'effects', 'lista_desconhecida']) {
  const p = comChave(lista), copia = seg.semSegredos(comChave(lista));
  const n = seg.tirarChaves(p);
  if (n !== 1 || JSON.stringify(p).includes('CHAVE-FALSA') || !E.apiTinha[2] || E.apiTinha[2].join() !== 'true,true') vazou.push('tirarChaves em ' + lista);
  if (copia.tirados !== 1 || JSON.stringify(copia.pac).includes('CHAVE-FALSA')) vazou.push('semSegredos em ' + lista);
}
// with real files given: none may keep a Web API setting after being opened
let comApi = 0;
for (const f of arquivos) {
  if (!fs.existsSync(f)) continue;
  let d = JSON.parse(fs.readFileSync(f, 'utf8')); if (!(d.formato && d.preset)) { if (!(d.furni && d.wired)) continue; d = { preset: d }; }
  const ids = new Set(d.preset.furni.filter(x => x.className === 'wf_xtra_var_web_api').map(x => x.id));
  const cfgs = () => Object.values(d.preset.wired).filter(Array.isArray).flat().filter(e => ids.has(e.wiredId) && e.config).length;
  if (cfgs()) { comApi++; seg.tirarChaves(d); if (cfgs()) vazou.push(path.basename(f) + ': a configuração da Web API ficou'); }
}
console.log('chaves da Web API apagadas ao abrir:', vazou.length ? 'NÃO' : 'sim', '| arquivos reais com chaves:', comApi); vazou.forEach(x => console.log('  ', x));
process.exit(falhas.length || furou.length || vazou.length ? 1 : 0);
