#!/usr/bin/env node
/* A BATERIA DO GERADOR (scripts/gerar.mjs).
 *
 *     node .github/test-gerador.mjs
 *
 * Corre o gerador VERDADEIRO, com o env: do passo «Gerar o site» do
 * publicar.yml (o BASE e o SITE da produção), numa cópia leve do repositório —
 * tudo o que o git conhece menos as fotografias (centenas de MB) e os dados —
 * com os dados de cada caso, e lê o HTML que ele escreveu. Cada corrida leva
 * uma décima de segundo. Prova:
 *   · o horário do JSON-LD sai dos dados: hoje, o mesmo, byte a byte, que estava
 *     escrito à mão; mudá-lo muda o que o Google lê; uma linha que não se
 *     percebe fica de fora e as outras vão;
 *   · um fixo leva «rede fixa» e um telemóvel «rede móvel», em todo o lado onde
 *     há um número; sem o telefone 2, nenhuma linha nem ligação vazia;
 *   · nada do que vem dos dados sai do sítio onde é escrito (texto, atributo,
 *     endereço tel:/wa.me/mailto, JSON dentro de <script>), mesmo os valores que
 *     as regras recusam — o gerador defende-se sozinho de um commit à mão;
 *   · os dados que o gerador ignorava chegam ao site: o email, a sede social, a
 *     forma jurídica, o capital, o CAE, «Onde estamos», a localidade, o ano de
 *     construção;
 *   · os marcadores das páginas legais: um que não existe, ou um obrigatório
 *     vazio, param a construção sem tocar no _site; um opcional vazio tira a
 *     linha;
 *   · apagar cada chave do definicoes.json e de duas viaturas (é o que o
 *     backoffice faz a um campo que fica vazio): ou as regras param a
 *     publicação, ou o site sai sem «undefined», ligações vazias nem linhas em
 *     branco.
 *
 * A PROVA AO CONTRÁRIO: com --gerador-de <commit>, o gerador e os conteudo/*.md
 * vêm desse commit (o resto da cópia é o de agora). Contra o main, a bateria
 * tem de falhar nos defeitos que este ramo corrige — senão não prova nada. */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync, readdirSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import * as R from './regras.mjs';
import { conferirAssinatura } from '../scripts/assinatura-r-digital.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = mkdtempSync(join(tmpdir(), 'lr-gerador-'));
const YAML = readFileSync(join(RAIZ, '.github', 'workflows', 'publicar.yml'), 'utf8');

let passou = 0; let falhou = 0;
const certo = (c, d, extra = '') => {
  if (c) { passou++; console.log(`  ✓ ${d}`); } else { falhou++; console.log(`  ✗ ${d}${extra ? `  — ${String(extra).slice(0, 1500)}` : ''}`); }
};
const secao = (t) => console.log(`\n— ${t}`);
const clonar = (x) => JSON.parse(JSON.stringify(x));

/* O env: do passo «Gerar o site», tal como está escrito no publicar.yml. */
function envDoGerar() {
  const linhas = YAML.split('\n');
  const i0 = linhas.findIndex((l) => l.trim() === '- name: Gerar o site');
  const ind = (l) => l.match(/^ */)[0].length;
  const out = {};
  let dentro = false; let indEnv = 0;
  for (let i = i0 + 1; i < linhas.length; i++) {
    const l = linhas[i];
    if (l.trim() && ind(l) <= ind(linhas[i0])) break;
    if (/^\s*env:\s*$/.test(l)) { dentro = true; indEnv = ind(l); continue; }
    if (dentro) {
      if (l.trim() && ind(l) <= indEnv) { dentro = false; continue; }
      const m = l.match(/^\s*([A-Z_]+):\s*(.*)$/);
      if (m) out[m[1]] = m[2].replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');
    }
  }
  return out;
}
const ENV = envDoGerar();
const DE = process.argv.includes('--gerador-de') ? process.argv[process.argv.indexOf('--gerador-de') + 1] : null;
const SITE = ENV.SITE;

/* A cópia leve do repositório. */
const BASE_REPO = join(TMP, 'base');
for (const f of execFileSync('git', ['-C', RAIZ, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean)) {
  if (/^(assets\/(veiculos|fotos)|_fonte|data)\//.test(f)) continue;
  mkdirSync(dirname(join(BASE_REPO, f)), { recursive: true });
  writeFileSync(join(BASE_REPO, f), readFileSync(join(RAIZ, f)));
}
if (DE) {
  for (const f of ['scripts/gerar.mjs', ...['privacidade', 'termos', 'garantia', 'resolucao-de-litigios'].map((n) => `conteudo/${n}.md`)]) {
    writeFileSync(join(BASE_REPO, f), execFileSync('git', ['-C', RAIZ, 'show', `${DE}:${f}`], { encoding: 'utf8' }));
  }
  console.log(`(o gerador e os conteudo/*.md de ${DE})`);
}
const lerJson = (rel) => JSON.parse(readFileSync(join(RAIZ, rel), 'utf8'));
const lerPasta = (rel) => Object.fromEntries(readdirSync(join(RAIZ, rel)).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), lerJson(`${rel}/${f}`)]));
const DEF = lerJson('data/definicoes.json');
const VIATURAS = lerPasta('data/viaturas');
const VENDIDAS = lerPasta('data/viaturas/vendidas');
/* As viaturas de ensaio (.github/ensaio/): J e P são cópias fixas, e não as do
   dono — ele vende e muda as dele quando quer (a 9 nov 2026 vendeu as duas).
   As dele com o mesmo nome saem, para não haver duas. */
for (const [pasta, mapa] of [['viaturas', VIATURAS], ['vendidas', VENDIDAS]]) {
  const rel = `.github/ensaio/${pasta}`;
  for (const [nome, v] of Object.entries(lerPasta(rel))) { delete VIATURAS[nome]; delete VENDIDAS[nome]; mapa[nome] = v; }
}
const J = 'jaguar-xf-2-2-d-premium-luxury';   // à venda, com preço
const P = 'ford-puma-titanium';               // brevemente, sem preço

/* Um relógio de ensaio para o gerador: `hoje` (ISO) passa a ser o new Date() e o
   Date.now() dele, por um --import no NODE_OPTIONS. O gerador não sabe de nada. */
const relogio = (hoje) => `--import=data:text/javascript,${encodeURIComponent(
  `const D=Date,t=D.parse(${JSON.stringify(hoje)});globalThis.Date=class extends D{constructor(...a){super(...(a.length?a:[t]))}static now(){return t}};`)}`;

/* Gera o site de um caso: os dados (por omissão, os de hoje), mais ficheiros
   soltos (fotografias de ensaio, um conteúdo/ mudado) e, se for preciso, outro dia. */
function gerar({ definicoes = DEF, viaturas = VIATURAS, vendidas = VENDIDAS, ficheiros = {}, hoje = null } = {}) {
  const dir = mkdtempSync(join(TMP, 'caso-'));
  cpSync(BASE_REPO, dir, { recursive: true });
  mkdirSync(join(dir, 'data', 'viaturas', 'vendidas'), { recursive: true });
  writeFileSync(join(dir, 'data', 'definicoes.json'), typeof definicoes === 'string' ? definicoes : `${JSON.stringify(definicoes, null, 2)}\n`);
  for (const [pasta, mapa] of [['viaturas', viaturas], ['vendidas', vendidas]]) {
    for (const [nome, v] of Object.entries(mapa)) writeFileSync(join(dir, R.ficheiroDaViatura(pasta, nome)), JSON.stringify(v, null, 2));
  }
  for (const [rel, t] of Object.entries(ficheiros)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), t); }
  const relogioEnv = hoje ? { NODE_OPTIONS: [process.env.NODE_OPTIONS, relogio(hoje)].filter(Boolean).join(' ') } : {};
  const r = spawnSync('node', ['scripts/gerar.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...ENV, ...relogioEnv } });
  const ler = (rel) => (existsSync(join(dir, '_site', rel)) ? readFileSync(join(dir, '_site', rel), 'utf8') : null);
  const paginas = () => {
    const out = [];
    const andar = (rel) => {
      for (const e of readdirSync(join(dir, '_site', rel), { withFileTypes: true })) {
        const r2 = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { if (r2 !== 'assets' && r2 !== 'fotos') andar(r2); } else if (e.name.endsWith('.html')) out.push(r2);
      }
    };
    if (existsSync(join(dir, '_site'))) andar('');
    return out;
  };
  return { status: r.status, out: r.stdout, err: r.stderr, ler, paginas, dir, apagar: () => rmSync(dir, { recursive: true, force: true }) };
}

/* Os blocos JSON-LD de uma página: o texto cru e o objecto. */
/* Um bloco que não se lê (um «</script» que o fechou a meio) dá obj null. */
const lerOuNull = (t) => { try { return JSON.parse(t); } catch { return null; } };
const jsonLD = (html) => [...String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => ({ cru: m[1], obj: lerOuNull(m[1]) }));
const dealer = (html) => jsonLD(html).map((b) => b.obj).find((o) => o && o['@type'] === 'AutoDealer') || null;
/* Os valores de um atributo, já descodificados como o browser os lê. */
const desc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const atributos = (html, nome) => [...String(html).matchAll(new RegExp(`\\s${nome}="([^"]*)"`, 'g'))].map((m) => desc(m[1]));
const contar = (html, re) => (String(html).match(re) || []).length;
/* O que nunca pode aparecer num site gerado: um valor que não existia, uma
   ligação vazia, um separador ou uma vírgula soltos, uma linha do horário em
   branco. */
const LIXO = /undefined|\bNaN\b|\[object Object\]|>null<|href=""|href="tel:\+351"|href="mailto:"|wa\.me\/(?:"|\?)|<li><span><\/span><span><\/span><\/li>|<li data-dias=""><span><\/span><span><\/span><\/li>|, <\/|· <\/|> · |Stand em ,/;
const lixoEm = (g) => g.paginas().flatMap((p) => { const m = g.ler(p).match(LIXO); return m ? [`${p}: «${g.ler(p).slice(Math.max(0, m.index - 60), m.index + 40).replace(/\s+/g, ' ')}»`] : []; });

try {
  /* ================================================================== */
  secao('os dados de hoje');
  const hoje = gerar();
  certo(hoje.status === 0, 'o gerador corre com os dados de hoje', hoje.err.slice(-500));
  const aMao = [
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '09:00', closes: '19:00' },
    { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Saturday', opens: '09:00', closes: '13:00' },
  ];
  const paginasComDealer = hoje.paginas().filter((p) => dealer(hoje.ler(p)));
  /* (os mínimos são os que as viaturas de ensaio garantem com o stand vazio) */
  certo(paginasComDealer.length >= 5 && paginasComDealer.every((p) => JSON.stringify(dealer(hoje.ler(p)).openingHoursSpecification) === JSON.stringify(aMao)),
    `o horário do JSON-LD sai dos dados e é, nas ${paginasComDealer.length} páginas com o stand, o que estava escrito à mão (segunda a sexta 9-19, sábado 9-13, o domingo fechado não vai)`);
  certo(lixoEm(hoje).length === 0, `nenhuma das ${hoje.paginas().length} páginas tem «undefined», ligações vazias, separadores soltos ou linhas em branco`, lixoEm(hoje).slice(0, 5).join(' | '));
  const semFaixa = hoje.paginas().flatMap((p) => conferirAssinatura(hoje.ler(p)).map((e) => `${p}: ${e}`));
  certo(semFaixa.length === 0, 'todas as páginas acabam na faixa «Desenvolvido por R-Digital»', semFaixa.slice(0, 5).join(' | '));

  /* A FAIXA DA HORA DO IPHONE. O Safari pinta-a com a cor do que estiver preso ao
     cimo do ecrã, e guarda a última que viu enquanto essa peça estiver na página.
     Com o menu aberto tirava o branco dele ao cabeçalho, que nunca sai, e a hora
     ficava branca para sempre, também por cima do rodapé escuro (30 dez 2026). As
     duas peças do cimo é que lhe dão a cor e a tiram; aqui prova-se o que ele
     precisa de encontrar para as ler. */
  const css = hoje.ler('assets/css/estilo.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const regra = (sel) => Object.fromEntries([...css.matchAll(new RegExp(`(?:^|[}\\n])\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))]
    .flatMap((m) => m[1].split(';')).map((d) => d.split(/:(.*)/s).slice(0, 2).map((x) => x.trim())).filter(([k]) => k));
  const [peca, aberta, doMenu, vazia, topo, menu, menuAberto] = ['.topo__hora', 'body.menu-aberto .topo__hora', '.topo__hora--menu', '.topo__hora--vazia', '.topo', '.menu', 'body.menu-aberto .menu'].map(regra);
  const seg = (t) => parseFloat(String(t).match(/(\d*\.?\d+)s\b/)?.[1]);
  const comMenu = hoje.paginas().filter((p) => hoje.ler(p).includes('id="menu"'));
  const semPecas = comMenu.filter((p) => !/<\/a>\s*<i class="topo__hora topo__hora--vazia" aria-hidden="true"><\/i><i class="topo__hora topo__hora--menu" aria-hidden="true"><\/i>\s*<header class="topo"/.test(hoje.ler(p)));
  certo(comMenu.length > 5 && semPecas.length === 0, `a hora no iPhone: nas ${comMenu.length} páginas com menu, as duas peças do cimo estão fora do <header> (dentro dele, o Safari lia o cabeçalho), a do menu por cima da vazia`, semPecas.slice(0, 5).join(' | '));
  certo(peca.position === 'fixed' && peca.inset === '0 0 auto' && parseFloat(peca.height) > 10 && +peca['z-index'] > +topo['z-index'] && peca['pointer-events'] === 'none' && peca.display === 'none' && aberta.display === 'block',
    '   só existem com o menu aberto, de lado a lado, por cima do cabeçalho, com mais de 10 px (menos do que isso o Safari não lê) e sem se deixarem tocar', JSON.stringify([peca, aberta]));
  certo(doMenu['background-color'] !== undefined && doMenu['background-color'] === menu.background && doMenu['background-clip'] === 'text' && !Object.keys(vazia).some((k) => k.startsWith('background')),
    '   a do menu tem a cor dele e não se vê; a vazia não tem cor nenhuma', JSON.stringify([doMenu, menu.background, vazia]));
  certo(/^display [\d.]+s allow-discrete$/.test(vazia.transition || '') && seg(vazia.transition) > seg(regra(':root')['--t']) && doMenu.transition === undefined,
    '   ao fechar, a do menu sai logo, e a vazia só depois de o menu se desfazer', JSON.stringify([vazia, regra(':root')['--t']]));
  certo(menu['pointer-events'] === 'none' && menuAberto['pointer-events'] === 'auto', '   e, a desfazer-se, o menu já não conta para o Safari', JSON.stringify([menu, menuAberto]));
  const inicio = hoje.ler('index.html');
  certo(contar(inicio, /\(Chamada para a rede móvel nacional\)/g) === 6 && contar(inicio, /rede fixa/g) === 0, 'a página inicial tem a nota «rede móvel» nos 6 sítios onde há número ou botão que liga (cabeçalho, menu, rodapé ×2, «Venha ver ao vivo» e o «Ligar agora» dela) e nenhuma «rede fixa»');
  /* A nota do custo da chamada vai junto de CADA número, mesmo que os dois
     telemóveis sejam da mesma rede: nunca uma só para vários (DL 59/2021). */
  const contactosHoje = hoje.ler('contactos/index.html');
  const factosHoje = contactosHoje.match(/<ul class="visita__factos">([\s\S]*?)<\/ul>/)[1];
  const linhasTelHoje = [...factosHoje.matchAll(/<li>(?:(?!<\/li>)[\s\S])*?href="tel:[\s\S]*?<\/li>/g)].map((m) => m[0]);
  certo(linhasTelHoje.length === 2 && linhasTelHoje[0].includes('961 053 363') && !linhasTelHoje[0].includes('916 228 513') && linhasTelHoje[1].includes('916 228 513')
    && linhasTelHoje.every((l) => l.includes('(Chamada para a rede móvel nacional)')) && !/·\s*<a/.test(factosHoje),
    'Contactos: os dois telemóveis, cada um na sua linha e cada um com a sua nota (não uma só para os dois)', linhasTelHoje.join(' ‖ '));
  certo(hoje.ler('termos/index.html').includes('<li>Telefones: 961 053 363 (Chamada para a rede móvel nacional) e 916 228 513 (Chamada para a rede móvel nacional)</li>'),
    'os Termos: a nota a seguir a cada um dos dois telemóveis', hoje.ler('termos/index.html').match(/<li>Telefone[^<]*<\/li>/));
  hoje.apagar();

  /* ================================================================== */
  secao('o horário: o dono muda-o, e o Google também');
  {
    const d = clonar(DEF);
    d.horario = [
      { dias: 'Segunda a sexta', horas: '9h-12h30 e 14h-19h' },
      { dias: 'Sábado', horas: '9:00 - 13:00' },
      { dias: 'Feriados', horas: 'Por marcação' },
      { dias: 'Domingo', horas: '10h às 12h' },
      { dias: '', horas: '' },
    ];
    const g = gerar({ definicoes: d });
    const ld = (dealer(g.ler('index.html')) || {}).openingHoursSpecification;
    certo(g.status === 0 && JSON.stringify(ld) === JSON.stringify([
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '09:00', closes: '12:30' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '14:00', closes: '19:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Saturday', opens: '09:00', closes: '13:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Sunday', opens: '10:00', closes: '12:00' },
    ]), 'o JSON-LD segue o horário novo: dois intervalos à semana, o sábado, o domingo; a linha «Feriados · Por marcação» fica de fora', JSON.stringify(ld));
    const lista = g.ler('contactos/index.html').match(/<ul class="horario horario--visita" id="horario-contactos">([\s\S]*?)<\/ul>/)[1];
    certo(contar(lista, /<li /g) === 4 && lista.includes('<span>Feriados</span><span>Por marcação</span>'), 'no site, a lista mostra as 4 linhas escritas — a que o Google não percebe também — e não a linha toda vazia');
    certo(R.problemas({ definicoes: d }).some((p) => p.chave === 'definicoes:horario.3:google' && p.lembrete) && R.problemas({ definicoes: d }).some((p) => p.chave === 'definicoes:horario.5:vazia'),
      '   e as regras lembram a linha que ficou de fora do Google, e avisam da linha vazia');
    g.apagar();
    const nada = clonar(DEF); nada.horario = [{ dias: 'Por marcação', horas: 'Ligue-nos' }];
    const g2 = gerar({ definicoes: nada });
    certo(g2.status === 0 && dealer(g2.ler('index.html')) && !('openingHoursSpecification' in dealer(g2.ler('index.html'))), 'nenhuma linha que se perceba: o JSON-LD não leva horário nenhum (melhor nada do que um errado)');
    g2.apagar();
  }

  /* ================================================================== */
  secao('telefones: um fixo diz «rede fixa», em todo o lado');
  {
    const d = clonar(DEF);
    d.contactos.telefone_1 = '253123456'; d.contactos.telefone_1_texto = '253 123 456';
    const g = gerar({ definicoes: d });
    certo(g.status === 0, 'um fixo no telefone 1 e um telemóvel no 2: o gerador corre', g.err.slice(-300));
    const FIXA = '(Chamada para a rede fixa nacional)'; const MOVEL = '(Chamada para a rede móvel nacional)';
    const pag = (p) => g.ler(p);
    const notasDe = (html) => [...html.matchAll(/253 123 456[\s\S]{0,260}?\(Chamada para a rede (fixa|móvel) nacional\)/g)].map((m) => m[1]);
    const inicio = pag('index.html');
    certo(contar(inicio, /\(Chamada para a rede fixa nacional\)/g) === 5 && contar(inicio, /\(Chamada para a rede móvel nacional\)/g) === 1,
      'página inicial: 5 notas «rede fixa» (cabeçalho, menu, rodapé, «Venha ver ao vivo» e o «Ligar agora» dela) e 1 «rede móvel» (o telemóvel do rodapé)');
    const topo = inicio.match(/<span class="topo__tel">[\s\S]*?<\/span><\/span>/)[0];
    const menu = inicio.match(/<p class="nota-chamada">[^<]*<\/p>/)[0];
    const rodape = inicio.match(/<h3>Contactos<\/h3>[\s\S]*?<\/ul>/)[0];
    certo(topo.includes('href="tel:+351253123456">253 123 456</a>') && topo.includes(FIXA) && menu === `<p class="nota-chamada">253 123 456 · ${FIXA}</p>`,
      '   o cabeçalho e o menu: o número fixo, a ligar para ele, com a nota dele', topo + menu);
    /* Só as linhas dos telefones (desde 9 nov 2026 há também a do email). */
    const linhasRodape = [...rodape.matchAll(/<li class="rodape__contacto">([\s\S]*?)<\/li>/g)].map((m) => m[1]).filter((l) => l.includes('href="tel:'));
    certo(linhasRodape.length === 2 && linhasRodape[0].includes('253 123 456') && linhasRodape[0].includes(FIXA) && linhasRodape[1].includes('916 228 513') && linhasRodape[1].includes(MOVEL),
      '   o rodapé: cada número com a nota da rede dele', rodape);
    const contactos = pag('contactos/index.html');
    const factos = contactos.match(/<ul class="visita__factos">([\s\S]*?)<\/ul>/)[1];
    const linhasTel = [...factos.matchAll(/<li>(?:(?!<\/li>)[\s\S])*?href="tel:[\s\S]*?<\/li>/g)].map((m) => m[0]);
    certo(linhasTel.length === 2 && linhasTel[0].includes('253 123 456') && linhasTel[0].includes(FIXA) && !linhasTel[0].includes('916') && linhasTel[1].includes('916 228 513') && linhasTel[1].includes(MOVEL),
      '   Contactos: um fixo e um telemóvel não partilham a nota — uma linha cada, cada uma com a sua', linhasTel.join(' ‖ '));
    certo(contactos.includes(`<p class="nota-chamada">${FIXA}</p>`) && !contactos.includes(`<p class="nota-chamada">${MOVEL}</p>`), '   e a nota debaixo de «Ligar agora» (que liga para o telefone 1) é a do fixo');
    const viatura = pag(`viaturas/${J}/index.html`);
    certo(/href="tel:\+351253123456">[\s\S]{0,1000}?253 123 456<\/a>\s*<p class="nota-chamada">\(Chamada para a rede fixa nacional\)<\/p>/.test(viatura), '   a ficha da viatura: o botão com o número, e a nota dele por baixo');
    const termos = pag('termos/index.html');
    certo(termos.includes(`<li>Telefones: 253 123 456 ${FIXA} e 916 228 513 ${MOVEL}</li>`), '   os Termos: «Telefones: 253 123 456 (… rede fixa …) e 916 228 513 (… rede móvel …)»', termos.match(/<li>Telefone[^<]*<\/li>/));
    certo(pag('privacidade/index.html').includes(`pelo telefone 253 123 456 ${FIXA}`) && pag('garantia/index.html').includes(`<strong>253 123 456</strong> ${FIXA}`), '   a Política de privacidade e a Garantia: o telefone 1, com a nota do fixo');
    const todas = g.paginas().map(pag);
    certo(todas.every((h) => notasDe(h).every((n) => n === 'fixa')), `   em nenhuma das ${todas.length} páginas o fixo aparece com «rede móvel»`);
    certo((dealer(inicio) || {}).telephone === '+351253123456' && (dealer(inicio) || {}).department?.telephone === '+351253123456', '   o JSON-LD leva o número novo');
    g.apagar();
    const dois = clonar(DEF);
    dois.contactos.telefone_1 = '253123456'; dois.contactos.telefone_1_texto = '253 123 456'; dois.contactos.telefone_2 = '221234567'; dois.contactos.telefone_2_texto = '22 123 4567';
    const g2 = gerar({ definicoes: dois });
    const f2 = g2.ler('contactos/index.html').match(/<ul class="visita__factos">([\s\S]*?)<\/ul>/)[1];
    certo(g2.status === 0 && contar(f2, /href="tel:/g) === 2 && contar(f2, /\(Chamada para a rede fixa nacional\)/g) === 2 && !f2.includes('móvel')
      && g2.ler('termos/index.html').includes(`<li>Telefones: 253 123 456 ${FIXA} e 22 123 4567 ${FIXA}</li>`), 'dois fixos: cada um com a sua nota, mesmo repetida (nunca uma só para os dois)');
    g2.apagar();
  }

  /* ================================================================== */
  secao('sem o telefone 2: nenhuma linha vazia');
  {
    const d = clonar(DEF); delete d.contactos.telefone_2; delete d.contactos.telefone_2_texto;
    const g = gerar({ definicoes: d });
    certo(g.status === 0, 'sem os dois campos do telefone 2: o gerador corre', g.err.slice(-300));
    const rodape = g.ler('index.html').match(/<h3>Contactos<\/h3>[\s\S]*?<\/ul>/)[0];
    const telefones = [...rodape.matchAll(/<li class="rodape__contacto">([\s\S]*?)<\/li>/g)].filter((m) => m[1].includes('href="tel:'));
    certo(telefones.length === 1 && rodape.includes('961 053 363'), 'o rodapé tem uma linha de telefone, a do 1 (antes eram duas, uma vazia a ligar para «tel:+351»)', rodape);
    const contactos = g.ler('contactos/index.html');
    const factos = contactos.match(/<ul class="visita__factos">([\s\S]*?)<\/ul>/)[1];
    certo(contar(factos, /href="tel:/g) === 1 && !/·\s*<a/.test(factos) && !/·\s*<\/b>/.test(factos), 'Contactos: só o telefone 1, sem «·» solto', factos);
    certo(/<meta name="description" content="[^"]*Telefone 961 053 363\. Horário e mapa\.">/.test(contactos), 'a descrição da página de Contactos diz «Telefone 961 053 363.» (era «Telefones 961 053 363 e .»)', contactos.match(/<meta name="description"[^>]*>/));
    certo(g.ler('termos/index.html').includes('<li>Telefone: 961 053 363 (Chamada para a rede móvel nacional)</li>'), 'os Termos: «Telefone: 961 053 363 (…)», no singular');
    const vazios = g.paginas().filter((p) => /href="tel:\+351"|<a href="tel:[^"]*"><\/a>/.test(g.ler(p)));
    certo(vazios.length === 0 && lixoEm(g).length === 0, `em nenhuma das ${g.paginas().length} páginas há ligação de telefone vazia, nem outro lixo`, [...vazios, ...lixoEm(g)].slice(0, 5).join(' | '));
    g.apagar();
  }

  /* ================================================================== */
  secao('um telefone que não se pode publicar pára a construção, sem tocar no _site');
  for (const [desc, mudar] of [
    ['telefone 1 com HTML («961053363"><script>»)', (c) => { c.telefone_1 = '961053363"><script>alert(1)</script>'; }],
    ['telefone 2 de um 800 (que nota se punha?)', (c) => { c.telefone_2 = '800123456'; c.telefone_2_texto = '800 123 456'; }],
    ['telefone 1 em falta', (c) => { delete c.telefone_1; }],
    ['telefone 2 sem o «como aparece»', (c) => { c.telefone_2_texto = ''; }],
  ]) {
    const d = clonar(DEF); mudar(d.contactos);
    const g = gerar({ definicoes: d, ficheiros: { '_site/marca.txt': 'o _site de antes' } });
    certo(g.status === 1 && /ERRO: o telefone [12] \(Dados do stand › Contactos\)/.test(g.err) && g.ler('marca.txt') === 'o _site de antes' && !existsSync(join(g.dir, '_site', 'index.html')),
      `${desc}: sai com 1, diz qual e onde se corrige, e o _site fica como estava`, `${g.status} ${g.err.slice(-300)}`);
    g.apagar();
  }

  /* ================================================================== */
  secao('valores hostis nos dados do stand (mesmo os que as regras recusam)');
  {
    const d = clonar(DEF);
    const XSS = '</script><script>alert(1)</script><!--';
    const LS = String.fromCharCode(0x2028);
    d.empresa.denominacao_social = 'Luís & Ricardo **Motors** [clique](javascript:alert(2)), Lda';
    d.empresa.nome_comercial = '<i>LR</i> "Motors"';
    d.empresa.capital_social = '20.000,00 € $& $1 $$';
    d.empresa.cae = '{{empresa.nif}} — `código`';
    d.empresa.forma_juridica = `Sociedade${LS}por quotas </script>`;
    d.stand.morada = 'Rua 1 <b>negrito</b> & "aspas"';
    d.stand.latitude = '41.6469" onmouseover="alert(3)';
    d.stand.mapa = 'javascript:alert(4)';
    d.redes.instagram = 'javascript:alert(5)';
    d.redes.facebook = 'https://exemplo.pt/"><script>alert(6)</script>';
    d.contactos.whatsapp = '351961053363"><script>alert(7)</script>';
    d.contactos.email = '"><script>alert(8)</script>@x.pt';
    d.textos.reclamo = XSS;
    d.textos.hero_titulo = '<img src=x onerror=alert(9)>';
    d.textos.sobre_texto = `Vendemos ${XSS} desde 2015`;
    d.textos.aviso_visita = 'Em **Vila do Conde** <script>alert(10)</script>';
    d.textos.locais = 'Vila Verde <b>&</b> Braga';
    d.horario[0].dias = `Segunda a sexta ${XSS}`;
    d.horario[2].horas = '"><img src=x onerror=alert(11)>';
    const g = gerar({ definicoes: d });
    certo(g.status === 0, 'o gerador corre (as regras parariam isto antes; aqui prova-se que o gerador não precisa delas para não partir)', g.err.slice(-300));
    const pags = g.paginas();
    const execucao = /<script>alert|<img src=x|<i>LR|<b>negrito|<b>&|onmouseover="alert|<!--(?! )/;
    const comExecucao = pags.filter((p) => execucao.test(g.ler(p).replace(/<!--\s[\s\S]*?-->/g, '')));
    certo(comExecucao.length === 0, `em nenhuma das ${pags.length} páginas um valor hostil vira marcação (<script>, <img>, <b>, atributos, um «<!--» a abrir comentário)`, comExecucao.slice(0, 5).join(', '));
    /* Um «</script» por escapar FECHA o bloco a meio: o que se apanha até ao
       primeiro «</script>» já não o tem, mas deixa de ser JSON. Por isso a
       prova é que todos os blocos se lêem — e a ida e volta, logo a seguir. */
    const blocos = pags.flatMap((p) => jsonLD(g.ler(p)).map((b) => ({ p, ...b })));
    /* (os mínimos são os que as viaturas de ensaio garantem com o stand vazio) */
    certo(blocos.length >= 16 && blocos.every((b) => b.obj !== null && !/<!--/.test(b.cru)), `os ${blocos.length} blocos JSON-LD lêem-se todos como JSON, sem um «<!--» por escapar (um «</script» de um texto partia-os a meio)`,
      blocos.filter((b) => b.obj === null).slice(0, 3).map((b) => `${b.p}: ${b.cru.slice(-80)}`).join(' | '));
    const ld = dealer(g.ler('index.html')) || {};
    certo(ld.legalName === d.empresa.denominacao_social && ld.name === d.empresa.nome_comercial && (ld.address || {}).streetAddress === d.stand.morada,
      '   e lidos como JSON, os valores são exactamente os que o dono escreveu (o escape não muda o texto)', JSON.stringify([ld.legalName, ld.name, (ld.address || {}).streetAddress]));
    certo(!('geo' in ld) && JSON.stringify(ld.sameAs) === '[]' && !('email' in ld), '   o JSON-LD não leva coordenadas que não são números, redes que não são https://, nem um email que não é email');
    const hrefs = pags.flatMap((p) => [...atributos(g.ler(p), 'href'), ...atributos(g.ler(p), 'src')]);
    const maus = hrefs.filter((h) => /^\s*javascript:/i.test(h) || /["<>]/.test(h));
    certo(hrefs.length > 500 && maus.length === 0, `nenhum dos ${hrefs.length} endereços (href, src) é «javascript:» ou tem aspas ou «<>» por codificar`, maus.slice(0, 5).join(' | '));
    const inicio = g.ler('index.html');
    certo(!/rodape__rede" href="[^"]*" target="_blank" rel="noopener me" aria-label="(Instagram|Facebook)"/.test(inicio), '   as redes que não são https:// não aparecem no rodapé');
    const zap = atributos(inicio, 'href').filter((h) => h.startsWith('https://wa.me/'));
    certo(zap.length >= 3 && zap.every((h) => h === `https://wa.me/${encodeURIComponent(d.contactos.whatsapp)}`), '   o WhatsApp vai codificado no endereço (wa.me), em todos os botões', zap[0]);
    certo(atributos(inicio, 'href').some((h) => h === `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${d.stand.morada}, ${d.stand.codigo_postal} ${d.stand.localidade}`)}`), '   sem coordenadas que sejam números, o «Como chegar» leva à morada');
    certo(atributos(inicio, 'href').some((h) => h === `https://www.google.com/maps?q=${encodeURIComponent(`${d.stand.morada}, ${d.stand.codigo_postal} ${d.stand.localidade}`)}`) && !inicio.includes('javascript:alert(4)'), '   e o link do mapa que não é https:// passa a um feito da morada');
    const termos = g.ler('termos/index.html');
    certo(termos.includes('Luís &amp; Ricardo **Motors** [clique](javascript:alert(2)), Lda') && !/<a href="javascript/.test(termos), 'nos Termos, os asteriscos e o «[x](…)» de um dado ficam texto: nem negrito, nem ligação');
    certo(termos.includes('capital social de 20.000,00 € $&amp; $1 $$') && termos.includes('<li>CAE {{empresa.nif}} — `código`</li>'), '   «$&», «$1» e «$$» chegam como estão (não são padrões de substituição), e um «{{…}}» num dado não se volta a preencher');
    const rodape = inicio.match(/<p class="rodape__texto">([\s\S]*?)<\/p>/)[1];
    certo(rodape === `${'&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;!--'}. Stand em Vila Verde &lt;b&gt;&amp;&lt;/b&gt; Braga, com oficina própria.`, '   a frase do rodapé: a frase da marca e «Onde estamos», escapadas', rodape);
    g.apagar();
  }

  /* ================================================================== */
  secao('valores hostis numa viatura e nos nomes dos ficheiros (o gerador sem a cópia neutralizada)');
  {
    const SLUG = "carro&x'y";
    const PASTA = `assets/veiculos/${SLUG}`;
    const v = {
      marca: '<img src=x onerror=alert(1)>', modelo: 'Modelo "aspas"', versao: "1.0 'plica' </script>", tipo: 'carro', carrocaria: 'SUV',
      preco: '"><b>caro</b>', estado: 'disponivel" onmouseover="alert(2)', publicado: true, destaque: true, ordem: 1,
      ano: '2020"><i>', km: '<i>9</i>', combustivel: 'Gasolina', caixa: 'Manual', potencia: 100,
      descricao: 'Bom **carro**.</script><script>alert(3)</script><!-- fim',
      equipamento: ['<b>Ar</b>', 'GPS "novo"'], garantia: '<u>18</u> meses',
      fotos: [`${PASTA}/a"b.jpg`, `${PASTA}/c<d>.jpg`, `${PASTA}/e&f'g.jpg`],
    };
    const ficheiros = { [`${PASTA}/a"b.jpg`]: 'x', [`${PASTA}/c<d>.jpg`]: 'x', [`${PASTA}/e&f'g.jpg`]: 'x' };
    for (const w of [480, 960, 1600]) ficheiros[`assets/fotos/${SLUG}/e&f'g-${w}.webp`] = 'x';
    const vendida = { ...clonar(VENDIDAS['volvo-v60-24-d6-r-design-phev']), estado: 'vendido' };
    const g = gerar({ viaturas: { [SLUG]: v, [J]: VIATURAS[J] }, vendidas: { 'v"w': vendida }, ficheiros });
    certo(g.status === 0, 'o gerador corre com a viatura hostil e com nomes de ficheiro com aspas, «<>», «&» e plicas', g.err.slice(-400));
    const pagina = g.ler(`viaturas/${SLUG}/index.html`);
    const lista = g.ler('viaturas/index.html');
    const inicio = g.ler('index.html');
    const todas = g.paginas().map((p) => [p, g.ler(p)]);
    const marc = todas.filter(([, h]) => /<img src=x|<script>alert|<b>caro|<i>9|<b>Ar|<u>18|onmouseover="alert/.test(h.replace(/<!--\s[\s\S]*?-->/g, ''))).map(([p]) => p);
    certo(pagina && marc.length === 0, `em nenhuma das ${todas.length} páginas um valor da viatura vira marcação`, marc.join(', '));
    certo(!/NaN/.test(pagina + lista + inicio), '   e uns quilómetros que não são número não aparecem como «NaN km»');
    const cartao = (lista.match(/<article class="cartao [^>]*>/g) || []).find((a) => a.includes('data-km="&lt;i&gt;9')) || '';
    certo(/^<article class="cartao cartao--disponivel"/.test(cartao) && cartao.includes('data-preco="&quot;&gt;&lt;b&gt;caro&lt;/b&gt;"') && cartao.includes('data-ano="2020&quot;&gt;&lt;i&gt;"') && cartao.includes('data-km="&lt;i&gt;9&lt;/i&gt;"'),
      'o cartão: a classe é um dos quatro estados, e o preço, o ano e os quilómetros vão escapados nos data-', cartao);
    const fotos = lerOuNull((pagina.match(/<script type="application\/json" id="fotos-json">([\s\S]*?)<\/script>/) || [])[1]) || [];
    certo(fotos.length === 3 && fotos.some((f) => f.src.includes('a"b.jpg')) && fotos.some((f) => f.src.includes('c<d>.jpg')) && !/<\/script/i.test((pagina.match(/id="fotos-json">([\s\S]*?)<\/script>/) || ['', ''])[1]),
      'a lista das fotografias da galeria (JSON num <script>) lê-se com os nomes tal e qual, e sem nada a fechar o <script>', JSON.stringify(fotos));
    const srcs = [...atributos(pagina, 'src'), ...atributos(pagina, 'srcset'), ...atributos(inicio, 'src'), ...atributos(inicio, 'srcset')].filter((s) => s.includes(SLUG));
    certo(srcs.length >= 5 && srcs.some((s) => s.includes('a"b.jpg')) && srcs.some((s) => s.includes('c<d>.jpg')) && srcs.some((s) => s.includes("e&f'g-960.webp")),
      `os ${srcs.length} src/srcset destas fotografias lêem-se, descodificados, com o nome certo (as aspas e o «<» escapados no atributo)`, srcs.slice(0, 4).join(' | '));
    const ld = jsonLD(pagina).map((b) => b.obj).find((o) => o && o['@type'] === 'Product');
    certo(ld && ld.description === v.descricao && ld.brand.name === v.marca, 'o JSON-LD da viatura, lido, tem a descrição e a marca exactamente como estão no ficheiro', JSON.stringify(ld && [ld.description, ld.brand]));
    const href = `/viaturas/${SLUG}/`;
    certo(atributos(lista, 'href').includes(href) && atributos(inicio, 'href').includes(href)
      && g.ler('sitemap.xml').includes(`<loc>${SITE}/viaturas/carro&amp;x&#39;y/</loc>`) && !/&(?!amp;|quot;|#39;|lt;|gt;)/.test(g.ler('sitemap.xml')),
      'um endereço com «&» e plica: as ligações lêem-se certas e o sitemap continua XML (todos os «&» escapados)', g.ler('sitemap.xml').match(/<loc>[^<]*carro[^<]*<\/loc>/));
    const stub = g.ler('viaturas/v"w/index.html');
    certo(stub && stub.includes('<meta http-equiv="refresh" content="0; url=/viaturas/#v-v&quot;w">') && stub.includes('<a href="/viaturas/#v-v&quot;w">') && lista.includes('id="v-v&quot;w"'),
      'o reencaminhamento de uma vendida com aspas no nome: o refresh e a ligação escapados, e a âncora é a do cartão', stub && stub.match(/<meta http-equiv[^>]*>/));
    g.apagar();
  }

  /* ================================================================== */
  secao('os dados que o gerador ignorava chegam ao site');
  {
    const d = clonar(DEF);
    d.contactos.email = 'geral@lrmotorsautomoveis.pt';
    d.sede_social = { morada: 'Rua Dom Egas Pais 837', codigo_postal: '4730-531', localidade: 'São Miguel Carreiras', distrito: 'Braga' };
    d.empresa.capital_social = '50.000,00 €';
    d.empresa.forma_juridica = 'Sociedade Unipessoal por Quotas';
    d.empresa.cae = '45200 — Manutenção e reparação de veículos automóveis';
    d.textos.locais = 'Vila Verde e Vila do Conde';
    d.stand.localidade = 'Prado';
    const vs = clonar(VIATURAS); vs[J].ano_construcao = 2012;
    const g = gerar({ definicoes: d, viaturas: vs });
    certo(g.status === 0, 'o gerador corre com os dados novos', g.err.slice(-300));
    const termos = g.ler('termos/index.html');
    certo(termos.includes('<li>Sociedade Unipessoal por Quotas, capital social de 50.000,00 €</li>') && termos.includes('<li>CAE 45200 — Manutenção e reparação de veículos automóveis</li>'),
      'os Termos: a forma jurídica, o capital e o CAE saem dos Dados legais da empresa (estavam escritos à mão)');
    certo(termos.includes('<li>Sede: Rua Dom Egas Pais 837, 4730-531 São Miguel Carreiras, Braga</li>') && termos.includes('<li>Stand: Rua 1, Lugar de Febros 52, 4730-251 Prado, Braga</li>') && !termos.includes('Sede e stand'),
      '   com a sede social preenchida, «Sede» e «Stand» em linhas separadas (sem ela: «Sede e stand», como hoje)');
    certo(termos.includes('<li>Email: geral@lrmotorsautomoveis.pt</li>'), '   e o email, quando há (DL 7/2004: o endereço electrónico é parte da identificação)');
    certo(g.ler('privacidade/index.html').includes('Sociedade Unipessoal por Quotas com sede na Rua Dom Egas Pais 837, 4730-531 São Miguel Carreiras, pessoa coletiva n.º 517541904'),
      'a Política de privacidade: o responsável com a sede social e a forma jurídica dos dados');
    const contactos = g.ler('contactos/index.html');
    certo(contactos.includes('<a href="mailto:geral@lrmotorsautomoveis.pt">geral@lrmotorsautomoveis.pt</a>') && /<h3>Contactos<\/h3>[\s\S]*?mailto:geral@lrmotorsautomoveis\.pt[\s\S]*?<\/ul>/.test(g.ler('index.html'))
      && (dealer(g.ler('index.html')) || {}).email === 'geral@lrmotorsautomoveis.pt', 'o email aparece nos Contactos, no rodapé de todas as páginas e no JSON-LD');
    const inicio = g.ler('index.html');
    certo(inicio.includes('Stand em Vila Verde e Vila do Conde, com oficina própria.') && inicio.includes('<h2 class="h-secao">Estamos em Prado</h2>') && inicio.includes('LR Motors · Prado</p>'),
      '«Onde estamos» vai para a frase do rodapé, e a localidade do stand para o «Estamos em …» da página inicial (os dois estavam escritos à mão)');
    const prod = jsonLD(g.ler(`viaturas/${J}/index.html`)).map((b) => b.obj).find((o) => o && o['@type'] === 'Product') || {};
    certo(prod.productionDate === '2012', 'o ano de construção, quando há, é o productionDate do JSON-LD (era sempre o da matrícula)', prod.productionDate);
    g.apagar();
    const semDistrito = clonar(DEF); delete semDistrito.stand.distrito; delete semDistrito.textos.locais; semDistrito.textos.reclamo = 'Os melhores usados!';
    const g2 = gerar({ definicoes: semDistrito });
    const i2 = g2.ler('index.html');
    certo(g2.status === 0 && i2.includes('<br>4730-251 Vila Verde</a>') && i2.includes('<br>4730-251 Vila Verde</span>') && !/Vila Verde, </.test(i2) && i2.includes('<p class="rodape__texto">Os melhores usados! Stand em Vila Verde, com oficina própria.</p>'),
      'sem distrito, a morada não fica com uma vírgula solta; sem «Onde estamos», a frase do rodapé usa a localidade; uma frase da marca com «!» não leva outro ponto');
    g2.apagar();
  }

  /* ================================================================== */
  secao('a garantia: selo para a da marca e para os 18 meses, sem «legal»; os 3 anos do stand só na ficha');
  {
    const copia = (extra) => ({ ...clonar(VIATURAS[J]), garantia_fabrica: '', ...extra });
    const soLivre = copia({ garantia: '18 meses' }); delete soLivre.garantia_legal;
    const vs = {
      [J]: VIATURAS[J],
      'g-marca': copia({ garantia_legal: R.GARANTIAS_LEGAIS[0], garantia_fabrica: 'Garantia de 3 anos da Peugeot (Spoticar), a contar da compra' }),
      'g-legal-3': copia({ garantia_legal: R.GARANTIAS_LEGAIS[0] }),
      'g-legal-18': copia({ garantia_legal: R.GARANTIAS_LEGAIS[1] }),
      'g-fabrica': copia({ garantia_legal: R.GARANTIAS_LEGAIS[1], garantia_fabrica: '03/2027' }),
      'g-marca-legal': copia({ garantia_legal: R.GARANTIAS_LEGAIS[1], garantia_fabrica: 'Garantia legal de 3 anos' }),
      'g-livre': soLivre,
    };
    const g = gerar({ viaturas: vs });
    certo(g.status === 0, 'o gerador corre', g.err.slice(-300));
    const pag = (s) => g.ler(`viaturas/${s}/index.html`) || '';
    const selo = (s) => (pag(s).match(/vit-selo--garantia">([^<]*)</) || [])[1];
    const linha = (s) => (pag(s).match(/<dt>Garantia<\/dt><dd>([^<]*)<\/dd>/) || [])[1];
    const texto = (s) => pag(s).replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
    certo(selo('g-marca') === 'Garantia de 3 anos da Peugeot' && linha('g-marca') === '3 anos da Peugeot (Spoticar), a contar da compra' && !/legal|DL 84\/2021/i.test(texto('g-marca')),
      'com a garantia da marca: o selo até à vírgula, a linha da ficha toda, e «legal» em lado nenhum da página', `${selo('g-marca')} | ${linha('g-marca')}`);
    certo(selo('g-legal-3') === undefined && linha('g-legal-3') === '3 anos' && selo('g-legal-18') === 'Garantia de 18 meses' && linha('g-legal-18') === '18 meses'
      && !/legal/i.test(texto('g-legal-3')),
      'só com a do stand: os 3 anos sem selo, os 18 meses com «Garantia de 18 meses», e a ficha diz só o prazo, sem «legal»', `${selo('g-legal-3')} | ${linha('g-legal-3')} | ${selo('g-legal-18')} | ${linha('g-legal-18')}`);
    certo(selo('g-livre') === undefined && linha('g-livre') === '18 meses',
      'só com o texto livre («18 meses»): também sem selo, e na ficha', `${selo('g-livre')} | ${linha('g-livre')}`);
    certo(selo('g-fabrica') === 'Garantia de fábrica até 03/2027' && linha('g-fabrica') === 'Garantia de fábrica até 03/2027',
      'o formato antigo da de fábrica («03/2027») lê-se como «Garantia de fábrica até 03/2027»', `${selo('g-fabrica')} | ${linha('g-fabrica')}`);
    certo(selo('g-marca-legal') === 'Garantia de 18 meses' && linha('g-marca-legal') === '18 meses',
      'um «legal» escrito na garantia da marca não passa por garantia da marca: fica a legal escolhida', `${selo('g-marca-legal')} | ${linha('g-marca-legal')}`);
    const nosCartoes = [...new Set([...`${g.ler('viaturas/index.html')}${g.ler('index.html')}`.matchAll(/vit-selo--garantia">([^<]*)</g)].map((m) => m[1]))].sort();
    certo(nosCartoes.includes('Garantia de 3 anos da Peugeot') && nosCartoes.every((t) => ['Garantia de 3 anos da Peugeot', 'Garantia de fábrica até 03/2027', 'Garantia de 18 meses'].includes(t)),
      'nos cartões, só os selos da marca e o dos 18 meses: nem «legal», nem «Garantia de 3 anos» da do stand', nosCartoes.join(' | '));
    certo(Object.keys(vs).every((s) => !pag(s).includes('painel__nota') && !/conformidade/i.test(texto(s))),
      'sem a nota da garantia por baixo dos botões, nem «garantia legal de conformidade» nas fichas');
    g.apagar();
  }

  /* ================================================================== */
  secao('o Natal na página inicial: a neve e a faixa só com uma promoção de Natal em vigor');
  {
    const dia = (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
    const agora = Date.now();
    const fim = new Date(agora + 20 * 864e5);
    const fimIso = fim.toISOString().slice(0, 10);
    const comPromo = (nome) => ({ ...clonar(VIATURAS[J]), preco: 10000, preco_anterior: 11000, promocao: nome, promocao_inicio: dia(new Date(agora - 864e5)), promocao_fim: dia(fim) });
    const longo = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${fimIso}T00:00:00Z`));
    const g1 = gerar({ viaturas: { [J]: comPromo('Preço Especial Natal') } });
    const i1 = g1.ler('index.html') || '';
    certo(g1.status === 0 && i1.includes(`<div class="hero__neve" aria-hidden="true" data-promo-fim="${fimIso}">`) && contar(i1, /<p class="faixa-natal" data-promo-fim="/g) === 1
      && i1.includes(`Preço Especial Natal em viaturas selecionadas, até ${longo}</span><a href="/viaturas/">Ver viaturas</a>`)
      && i1.indexOf('class="faixa-natal"') > i1.indexOf('class="hero__texto"'),
      'com uma promoção de Natal em vigor: a neve e a faixa (no fim do texto do hero), as duas com o fim em data-promo-fim (o site.js tira-as no dia a seguir)', g1.err.slice(-300));
    g1.apagar();
    const g2 = gerar({ viaturas: { [J]: comPromo('Preço Especial Outono') } });
    const g3 = gerar({ viaturas: { [J]: VIATURAS[J] } });
    const semNatal = [g2, g3].map((g) => g.ler('index.html') || '');
    certo(g2.status === 0 && g3.status === 0 && semNatal.every((h) => h.includes('hero__titulo') && !h.includes('hero__neve') && !h.includes('faixa-natal')),
      'sem promoção de Natal (outra promoção, ou nenhuma): nem neve nem faixa');
    g2.apagar(); g3.apagar();
  }

  /* ================================================================== */
  secao('o gorro de Natal no logótipo: na barra e no rodapé até ao Dia de Reis, e depois nada');
  {
    const gorros = (h) => [...String(h).matchAll(/<image class="gorro-natal" data-promo-fim="2027-01-06" href="([^"]+)"[^>]*\/><\/svg>/g)].map((m) => m[1]);
    const logos = (h) => contar(h, /<svg [^>]*aria-label="LR Motors"/g);
    const g1 = gerar({ hoje: '2026-12-24T18:00:00Z' });
    const paginas1 = g1.paginas().map((p) => g1.ler(p)).filter((h) => h.includes('class="marca"'));
    const i1 = g1.ler('index.html') || '';
    certo(g1.status === 0 && paginas1.length > 5 && paginas1.every((h) => gorros(h).length === 2 && logos(h) === 2)
      && i1.indexOf('gorro-natal') > i1.indexOf('class="marca"') && i1.lastIndexOf('gorro-natal') > i1.indexOf('class="rodape__marca"'),
      `na véspera de Natal: em todas as páginas (${paginas1.length}), um gorro dentro do logótipo da barra e outro no do rodapé, com o fim em data-promo-fim`, g1.err.slice(-300));
    const ref = gorros(i1)[0] || '';
    certo(/^\/assets\/img\/gorro-natal\.webp\?v=[0-9a-f]{8}$/.test(ref) && existsSync(join(g1.dir, '_site', ref.split('?')[0])),
      'a imagem do gorro vai para o site, com o sufixo de versão', ref);
    g1.apagar();
    const g2 = gerar({ hoje: '2027-01-07T09:00:00Z' });
    const paginas2 = g2.paginas().map((p) => g2.ler(p)).filter((h) => h.includes('class="marca"'));
    certo(g2.status === 0 && paginas2.length > 5 && paginas2.every((h) => !h.includes('gorro-natal') && logos(h) === 2),
      'a 7 de janeiro: sem gorro em página nenhuma, o logótipo como sempre', g2.err.slice(-300));
    g2.apagar();
  }

  /* ================================================================== */
  secao('os marcadores das páginas legais');
  {
    const termos = readFileSync(join(RAIZ, 'conteudo', 'termos.md'), 'utf8');
    const g = gerar({ ficheiros: { 'conteudo/termos.md': termos.replace('{{empresa.nif}}', '{{empresa.nipc}}'), '_site/marca.txt': 'antes' } });
    certo(g.status === 1 && /conteudo\/termos\.md: o marcador «\{\{empresa\.nipc\}\}» não existe\. Os que existem: empresa\.denominacao_social, /.test(g.err) && g.ler('marca.txt') === 'antes',
      'um marcador que não existe pára a construção, com o ficheiro e a lista dos que existem, e o _site fica como estava', g.err.slice(-300));
    g.apagar();
    const d = clonar(DEF); d.empresa.capital_social = '';
    const g2 = gerar({ definicoes: d });
    certo(g2.status === 1 && /«\{\{empresa\.capital_social\}\}» está vazio — preencha «Dados legais da empresa › Capital social»/.test(g2.err), 'um obrigatório vazio pára, e diz que campo preencher', g2.err.slice(-300));
    g2.apagar();
    const d3 = clonar(DEF); delete d3.empresa.cae;
    const g3 = gerar({ definicoes: d3 });
    certo(g3.status === 0 && !/<li>CAE/.test(g3.ler('termos/index.html')) && g3.ler('termos/index.html').includes('<li>Pessoa coletiva e matrícula n.º 517541904</li><li>Conservatória do Registo Comercial de Braga</li><li>Telefones:'), 'sem CAE, a linha do CAE sai inteira (não fica «CAE » sozinho)');
    g3.apagar();
    const resto = ['privacidade.md', 'termos.md', 'garantia.md', 'resolucao-de-litigios.md'].map((f) => readFileSync(join(RAIZ, 'conteudo', f), 'utf8'));
    certo(resto.every((t) => !/961|916|517541904|Febros|20\.000/.test(t)), 'nos conteudo/*.md já não há telefone, NIF, morada nem capital escritos à mão');
  }

  /* ================================================================== */
  secao('/fotos/ leva ao painel');
  {
    /* Era a ferramenta das fotografias (reduzia-as e mandava-as por um Worker,
       com uma chave pessoal do GitHub). Desde a troca, as fotografias
       carregam-se no painel, e o endereço que o stand tem guardado no telemóvel
       leva lá: refresh a zero, a ligação à vista, sem JavaScript, fora dos
       motores de busca. */
    const g = gerar();
    const f = g.ler('fotos/index.html') || '';
    const PAINEL = 'https://backoffice.lrmotorsautomoveis.pt/';
    certo(g.status === 0 && f.includes(`<meta http-equiv="refresh" content="0; url=${PAINEL}">`) && new RegExp(`<a href="${PAINEL}" rel="nofollow">[^<]+</a>`).test(f)
      && f.includes('<meta name="robots" content="noindex, nofollow">') && !/<script|\son[a-z]+=/i.test(f),
    'o /fotos/ leva ao painel: refresh a zero segundos, a ligação à vista, noindex, e sem JavaScript', f.slice(0, 700));
    certo(!/__WORKER_FOTOS__|workers\.dev|senha|localStorage/i.test(f) && /^Disallow: \/fotos\/$/m.test(g.ler('robots.txt') || '') && !(g.ler('sitemap.xml') || '').includes('/fotos/'),
      '   e já não leva a ferramenta antiga nem o endereço do Worker; fora do sitemap, e Disallow no robots.txt');
    g.apagar();
  }

  /* ================================================================== */
  secao('a ligação «Gestão» do rodapé leva ao painel');
  {
    const g = gerar();
    const comRodape = g.paginas().filter((p) => g.ler(p).includes('<footer class="rodape">'));
    const mal = comRodape.map((p) => [p, (g.ler(p).match(/<a class="rodape__gestao"[^>]*>Gestão<\/a>/) || [''])[0]])
      .filter(([, a]) => !(a.includes('href="https://backoffice.lrmotorsautomoveis.pt/"') && /\srel="[^"]*\bnofollow\b[^"]*"/.test(a)));
    const comPagesCms = g.paginas().filter((p) => /pagescms/i.test(g.ler(p)));
    /* (os mínimos são os que as viaturas de ensaio garantem com o stand vazio) */
    certo(g.status === 0 && comRodape.length >= 12 && mal.length === 0 && comPagesCms.length === 0,
      `nas ${comRodape.length} páginas com rodapé, «Gestão» leva ao painel, com rel="nofollow"; nenhuma página fala do Pages CMS`, [...mal.map(([p, a]) => `${p}: ${a || '(sem a ligação)'}`), ...comPagesCms].slice(0, 3).join(' | '));
    g.apagar();
  }

  /* ================================================================== */
  secao('das pastas das fotografias só saem imagens');
  {
    /* Quem grava conteúdo escreve na biblioteca (o Pages CMS aceita qualquer
       ficheiro no Media), e o site publicava tudo o que lá estivesse, na origem
       do site: um .html ou um .svg numa pasta de viatura corria JavaScript em
       lrmotorsautomoveis.pt. Só jpg, jpeg, png e webp (sem ligar a maiúsculas);
       o resto fica de fora e avisa — também numa subpasta, também nas geradas,
       e também uma «fotografia» solta na raiz que uma viatura diga usar. */
    const B = `assets/veiculos/${J}`;
    const fora = [`${B}/teste.html`, `${B}/teste.svg`, `${B}/teste.txt`, `${B}/.htaccess`, `${B}/sem-extensao`, `${B}/IMG_1.HEIC`, `${B}/fundo/teste.html`,
      `assets/fotos/${J}/intruso.html`, 'assets/veiculos/solta.svg'];
    const dentro = [`${B}/IMG_2.JPG`, `${B}/IMG_3.jpeg`, `${B}/IMG_4.png`, `${B}/IMG_5.webp`];
    const ficheiros = Object.fromEntries([...fora, ...dentro].map((f) => [f, f.endsWith('.svg') ? '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' : '<script>alert(1)</script>']));
    const vs = clonar(VIATURAS); vs[J].fotos = [...vs[J].fotos, 'assets/veiculos/solta.svg', ...dentro];
    const g = gerar({ viaturas: vs, ficheiros });
    const publicado = (rel) => existsSync(join(g.dir, '_site', rel));
    certo(g.status === 0 && fora.every((f) => !publicado(f)) && dentro.every(publicado),
      `das ${fora.length} que não são imagens (.html, .svg, .txt, .htaccess, sem extensão, .HEIC, numa subpasta, nas geradas, solta na raiz e «em uso») nenhuma vai para o _site; as 4 imagens vão (JPG, jpeg, png, webp)`,
      JSON.stringify({ publicadas: fora.filter(publicado), faltam: dentro.filter((f) => !publicado(f)), err: g.err.slice(-300) }));
    const avisadas = fora.filter((f) => g.err.includes(`!! ${f}: não é uma fotografia`));
    certo(avisadas.length === fora.length, '   e cada uma avisa no registo da publicação, com o caminho', fora.filter((f) => !avisadas.includes(f)).join(', '));
    const pagina = g.ler(`viaturas/${J}/index.html`) || '';
    certo(!pagina.includes('solta.svg') && dentro.every((f) => pagina.includes(f.split('/').pop())) && g.err.includes(`!! ${J}: a foto assets/veiculos/solta.svg não é uma imagem que o site publique — ignorada`),
      '   e a galeria não aponta para o que não foi publicado (a «solta.svg» da lista sai da galeria, com aviso; as imagens ficam)');
    g.apagar();
  }

  /* ================================================================== */
  secao('marcas, estados e tipos com nomes que um objecto herda');
  {
    /* A marca é texto livre, e o estado e o tipo também, para quem escreve o
       ficheiro à mão: as regras só avisam destes valores (não param nem
       escondem). As tabelas do gerador eram objectos normais, e «Constructor»,
       «__proto__», «toString» ou «hasOwnProperty» encontravam o que o objecto
       herda: um logótipo partido (viewBox="undefined"), uma marca a menos na
       faixa, a ordem das marcas baralhada, «undefined» no selo e no schema.org
       — e um tipo «__proto__» rebentava a ordenação do rodapé, o que parava a
       publicação inteira. (Memória «in aceita o protótipo».) */
    const NOMES = ['Constructor', '__proto__', 'toString', 'hasOwnProperty'];
    const vs = clonar(VIATURAS);
    NOMES.forEach((m, i) => { const k = m === 'Constructor' ? 'constructor' : m; vs[`proto-${i}`] = { ...clonar(VIATURAS[J]), marca: m, estado: k, tipo: k, fotos: [] }; });
    const aVendaV = [...Object.values(vs), ...Object.values(VENDIDAS)].filter((v) => v.publicado !== false && String(v.estado ?? '').trim() !== 'vendido' && typeof v.marca === 'string' && v.marca.trim());
    const conta = new Map(); for (const v of aVendaV) conta.set(v.marca.trim(), (conta.get(v.marca.trim()) || 0) + 1);
    const esperadas = [...conta.keys()].sort((a, b) => conta.get(b) - conta.get(a) || a.localeCompare(b, 'pt'));
    const g = gerar({ viaturas: vs });
    const inicio = g.ler('index.html') || '';
    const naFaixa = [...inicio.matchAll(/<li class="fita__item[^"]*"( aria-hidden="true")?><a class="marca-cartao"[\s\S]*?<span class="marca-cartao__nome">([^<]*)<\/span>/g)].filter((m) => !m[1]).map((m) => desc(m[2]));
    certo(g.status === 0, `o gerador corre com marcas, estados e tipos ${NOMES.map((m) => `«${m}»`).join(', ')}`, g.err.slice(-400));
    certo(JSON.stringify(naFaixa) === JSON.stringify(esperadas), `a faixa das marcas tem as ${esperadas.length} marcas à venda, cada uma uma vez, pela contagem e depois pelo nome — «__proto__» incluída`, `${JSON.stringify(naFaixa)} ≠ ${JSON.stringify(esperadas)}`);
    certo(inicio && !/viewBox="undefined"/.test(inicio) && lixoEm(g).length === 0, '   e nenhuma página tem um logótipo partido (viewBox="undefined") nem «undefined»', lixoEm(g).slice(0, 3).join(' | '));
    const fichas = NOMES.map((_, i) => g.ler(`viaturas/proto-${i}/index.html`) || '');
    const lista = g.ler('viaturas/index.html') || '';
    const classeDo = (m) => (lista.match(new RegExp(`<article class="cartao cartao--([a-z]+)"\\s+data-tipo="[^"]*" data-marca="${m}"`)) || [])[1];
    certo(fichas.every((h) => h.includes('"availability":"https://schema.org/InStock"')) && NOMES.every((m) => classeDo(m) === 'disponivel'),
      'um estado com um desses nomes vale «à venda» (InStock, cartão disponível), como qualquer estado que não existe');
    const rodape = (inicio.match(/<h3>Navegar<\/h3>[\s\S]*?<\/ul>/) || [''])[0];
    certo(['constructor', '__proto__', 'toString', 'hasOwnProperty'].every((t) => rodape.includes(`?tipo=${t}">${t}</a>`)), '   e um tipo com um desses nomes aparece no rodapé com o nome que tem', rodape.replace(/\s+/g, ' ').slice(0, 600));
    g.apagar();
  }

  /* ================================================================== */
  secao('a consola do CI: os dados não abrem comandos do runner');
  {
    /* O runner lê comandos no que o gerador escreve (.github/consola.mjs): uma
       linha a começar por «::» — basta uma mudança de linha num dado —, ou um
       «##[» em qualquer sítio de uma linha. Os avisos do gerador levam dados: o
       estado que não existe (com a marca e o modelo), a fotografia que falta.
       As linhas partem-se como o runner as parte: \n, \r e \r\n. */
    const vs = clonar(VIATURAS);
    vs[J].estado = 'disponivel\n::error title=Injectado::pelo estado';
    vs[J].marca = 'Jaguar ##[warning]Injectado pela marca';
    vs[P].fotos = [...(vs[P].fotos || []), `assets/veiculos/${P}/falta\r##[error]Injectado pela fotografia.jpg`];
    const g = gerar({ viaturas: vs });
    const linhas = `${g.out}\n${g.err}`.split(/\r\n|\r|\n/);
    const comandos = linhas.filter((l) => l.trimStart().startsWith('::') || l.includes('##['));
    certo(g.status === 0 && comandos.length === 0 && linhas.some((l) => /Jaguar ## \[warning\]Injectado pela marca XF" tem estado "disponivel ::error title=Injectado::pelo estado", que não existe/.test(l))
      && linhas.some((l) => /a foto assets\/veiculos\/ford-puma-titanium\/falta ## \[error\]Injectado pela fotografia\.jpg está na lista mas não existe/.test(l)),
    'um estado que não existe e uma fotografia que falta, com mudanças de linha e «##[»: os avisos saem numa linha só, e nenhum vira um comando do runner', comandos.slice(0, 3).join(' ‖ ') || g.err.slice(-400));
    g.apagar();
  }

  /* ================================================================== */
  secao('o caminho do backoffice: apagar cada chave, uma a uma');
  {
    const caminhos = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => { const c = pre ? `${pre}.${k}` : k; return v && typeof v === 'object' ? [c, ...caminhos(v, c)] : [c]; });
    const apagar = (o, c) => { const partes = c.split('.'); const ult = partes.pop(); let x = o; for (const p of partes) x = x[p]; if (Array.isArray(x)) x.splice(Number(ult), 1); else delete x[ult]; };
    let n = 0; let param = 0; const f = [];
    for (const c of caminhos(DEF)) {
      const d = clonar(DEF); apagar(d, c); n++;
      if (R.problemas({ definicoes: d }).some((p) => p.classe === 'bloqueia')) { param++; continue; }   // o CI pára antes de gerar
      const g = gerar({ definicoes: d });
      if (g.status !== 0) f.push(`${c}: o gerador saiu com ${g.status} (${g.err.trim().split('\n').pop()})`);
      else f.push(...lixoEm(g).map((x) => `${c}: ${x}`));
      g.apagar();
    }
    certo(f.length === 0 && n > 40, `definicoes.json: ${n} chaves apagadas; ${param} param a publicação nas regras, e com cada uma das outras ${n - param} o site sai limpo`, f.slice(0, 6).join(' | '));
    let nv = 0; const fv = [];
    for (const nome of [J, P]) {
      for (const k of Object.keys(VIATURAS[nome])) {
        const vs = clonar(VIATURAS); delete vs[nome][k]; nv++;
        /* A cópia que o CI dá ao gerador (as regras neutralizam: sem marca ou
           sem modelo, a viatura fica escondida). */
        const dados = { viaturas: Object.fromEntries(Object.entries(vs).map(([x, v]) => [x, JSON.stringify(v, null, 2)])) };
        const neut = R.neutralizar(dados, R.problemas(dados));
        for (const [fich, t] of Object.entries(neut.ficheiros)) vs[fich.split('/').pop().slice(0, -5)] = JSON.parse(t);
        const g = gerar({ viaturas: vs });
        if (g.status !== 0) fv.push(`${nome} sem ${k}: saiu com ${g.status}`);
        else fv.push(...lixoEm(g).map((x) => `${nome} sem ${k}: ${x}`));
        g.apagar();
      }
    }
    certo(fv.length === 0 && nv > 30, `viaturas: ${nv} chaves apagadas (o Jaguar e o Puma), com a cópia que o CI dá ao gerador — o site sai sempre limpo`, fv.slice(0, 6).join(' | '));
  }
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
