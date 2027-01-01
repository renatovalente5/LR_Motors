/* ==========================================================================
   LR MOTORS — gerador do site
   --------------------------------------------------------------------------
   Lê data/viaturas.json + data/definicoes.json e escreve HTML já pronto.

   Porquê um gerador e não desenhar os anúncios em JavaScript no browser:
   as páginas que valem dinheiro num stand são as de cada viatura ("BMW i4
   usado Braga"). Conteúdo que só existe depois de o JavaScript correr entra
   na segunda vaga de indexação do Google e, em sites novos, pode nunca lá
   chegar. Aqui cada viatura sai do build com <title>, meta description,
   canónico, Open Graph e JSON-LD no código-fonte.

   Porquê sem dependências: um stand não tem quem faça manutenção. Não há
   npm install, não há árvore de dependências a apodrecer, e daqui a três
   anos isto compila na mesma.

   Correr:  node scripts/gerar.mjs
   ========================================================================== */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, cpSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
/* As regras dos dados (as mesmas da guarda do CI e do painel): daqui sai o que
   o site diz ao Google do horário, a nota do custo da chamada de cada telefone,
   e o que é um email ou um endereço que se possa pôr num link. Um sítio só —
   o que as regras dizem que não se percebe é exactamente o que aqui fica de fora. */
import { lerHorario, notaDaChamada, emailValido, urlHttps, GARANTIAS_LEGAIS, RE_GARANTIA_FABRICA, promocaoDe } from '../.github/regras.mjs';
/* O que este script escreve na consola do CI leva dados (marcas, estados,
   caminhos de fotografias, nomes de ficheiros), e o runner lê comandos no que
   lá se escreve: cada aviso com dados passa pelo umaLinha() — ver
   .github/consola.mjs. */
import { umaLinha } from '../.github/consola.mjs';
/* AS PEÇAS LEGAIS COMUNS AOS SITES DO RENATO (legal-comum, instalada em
   ./legal-comum pelo instalar.mjs da biblioteca — não se edita aqui): o botão
   do Livro de Reclamações, os centros de arbitragem, a nota do custo da
   chamada, as frases da garantia, os destinatários da privacidade e as guardas
   que só avisam. Vieram com o grupo 1 da auditoria legal de out 2026. */
import {
  VERSAO as VERSAO_LEGAL, livroReclamacoes, livroCss, ralHtml, telefoneHtml,
  GARANTIA_BENS, GARANTIA_USADOS_18, procurarFrasesProibidas,
  destinatariosHtml, frasesPrivacidade, verificarIdentificacao, verificarProduto,
} from '../legal-comum/index.mjs';
import { assinatura } from './assinatura-r-digital.mjs';

/* Cada peça da biblioteca sai entre marcadores, como o CLI dela faz: é por eles
   que o verificar-versoes.mjs vê que versão está no ar. */
const legal = (peca, html) => `<!-- legal-comum:${peca} v${VERSAO_LEGAL} -->${html}<!-- /legal-comum:${peca} -->`;

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
const SAIDA = join(RAIZ, '_site');

const def = JSON.parse(readFileSync(join(RAIZ, 'data/definicoes.json'), 'utf8'));
/* Um ficheiro JSON por viatura, em data/viaturas/. É assim que o backoffice as
   trata — cada anúncio é uma entrada própria, cria-se e apaga-se sozinha, e dois
   anúncios editados ao mesmo tempo não colidem no mesmo ficheiro. */
const PASTA_VIATURAS = join(RAIZ, 'data/viaturas');
/* E as vendidas numa subpasta, para não estarem no caminho de quem trata do
   stock. Quem as move para lá é a publicação (.github/workflows/publicar.yml),
   a olhar para o campo `estado` — o backoffice não deixa arrastar ficheiros
   entre pastas. Aqui lêem-se as duas na mesma, porque para o site uma vendida
   continua a ser uma viatura: aparece na página, na lista e no mapa do site. */
const PASTA_VENDIDAS = join(PASTA_VIATURAS, 'vendidas');
/* Espaços a mais fora, à entrada e num sítio só.
   ---------------------------------------------------------------------------
   O cliente escreve estes campos à mão, ou cola-os do Standvirtual, e vêm com
   espaços atrás — «Land Rover », «Smart », «Polaris », «18 meses - Iva
   dedutível ». Nenhum deles se vê no ecrã, e todos contam:

   - a MARCA é o que agrupa a faixa «Escolha pela marca» e o filtro. «Land
     Rover » e «Land Rover» são duas marcas diferentes para o código: bastava
     ele escrever a segunda viatura sem o espaço para aparecerem dois cartões
     da mesma marca e duas opções iguais no filtro;
   - a etiqueta da garantia e o nome do modelo saíam com o espaço no meio do
     HTML, o que dá espaçamentos estranhos ao lado da pontuação.

   Limpa-se na leitura e não em cada uso: são vinte sítios a mostrar estes
   campos, e a próxima vez que alguém acrescentar um esquecia-se. */
function limparCampos(v) {
  const limpo = {};
  for (const [k, val] of Object.entries(v)) {
    /* U+2028 e U+2029 são separadores de linha do Unicode e vêm em texto colado
       de outros programas — há um na descrição do Corsa. Não são `\n`, por isso
       escapavam à divisão em parágrafos, e a mesma descrição vai também para a
       meta e para o JSON-LD, onde nada os trata. Normalizam-se aqui, à entrada,
       e não em cada sítio que os pudesse encontrar. */
    if (typeof val === 'string') limpo[k] = val.replace(/[\u2028\u2029]/g, '\n').trim();
    else if (Array.isArray(val)) {
      limpo[k] = val.map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '');
    } else limpo[k] = val;
  }
  return limpo;
}

/* O ENDEREÇO DA PÁGINA VEM DO NOME DO FICHEIRO, e não de um campo.
   ---------------------------------------------------------------------------
   Havia um campo `slug` que o cliente tinha de preencher à mão — «Endereço da
   página (referência)», com um parágrafo a explicar que só podia levar
   minúsculas e hífens e que NUNCA mais podia ser mudado. Era o campo mais
   técnico do backoffice inteiro, num formulário para o dono de um stand, e um
   erro nele partia o endereço de uma página já partilhada.

   Agora não existe. O Pages CMS já dá nome ao ficheiro a partir da marca, do
   modelo e da versão (passa-os pelo slugify dele), e é esse nome que manda —
   é a identidade do ficheiro de qualquer maneira, não há duas fontes de
   verdade que possam divergir. Os 16 ficheiros que já existiam tinham nome
   igual ao slug, por isso nenhum endereço mexeu.

   Normaliza-se, porque o nome gerado pode trazer hífens a mais: se a versão
   estiver vazia sai «renault-captur-.json», e o endereço não tem que herdar o
   traço solto. */
const slugDoFicheiro = (nomeDoFicheiro) =>
  nomeDoFicheiro.replace(/\.json$/, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');

const lerPasta = (pasta) =>
  (existsSync(pasta) ? readdirSync(pasta) : [])
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({
      ficheiro: join(pasta, f),
      v: { ...limparCampos(JSON.parse(readFileSync(join(pasta, f), 'utf8'))), slug: slugDoFicheiro(f) },
    }));

const ficheiros = [...lerPasta(PASTA_VIATURAS), ...lerPasta(PASTA_VENDIDAS)];

/* Duas pastas, um só site: dois ficheiros com o mesmo `slug` escreviam a mesma
   página um por cima do outro e ganhava o último a ser gerado, em silêncio. É
   o que aconteceria se a mudança de pasta falhasse a meio — o ficheiro copiado
   e o original ainda lá — ou se alguém criasse a viatura à mão nas Vendidas.
   Mata-se a construção: publicar meia venda é pior do que não publicar. */
const porSlug = new Map();
for (const { ficheiro, v } of ficheiros) {
  const anterior = porSlug.get(v.slug);
  if (anterior) {
    console.error(`\nERRO: duas viaturas com o mesmo endereço "${umaLinha(v.slug)}":`);
    console.error(umaLinha(`  ${relative(RAIZ, anterior)}`));
    console.error(umaLinha(`  ${relative(RAIZ, ficheiro)}`));
    console.error('Apague uma delas — provavelmente a que está fora da pasta certa.\n');
    process.exit(1);
  }
  porSlug.set(v.slug, ficheiro);
}

const todas = ficheiros
  .map(({ v }) => v)
  .sort((a, b) => (a.ordem ?? 999) - (b.ordem ?? 999));

/* O site vive em renatovalente5.github.io/LR_Motors/ enquanto não houver
   domínio próprio. Todos os caminhos passam por u() — escrever "/assets/..."
   à mão parte o site publicado e funciona em local, que é a pior combinação. */
const BASE = (process.env.BASE ?? '/LR_Motors').replace(/\/$/, '');
const SITE = process.env.SITE ?? `https://renatovalente5.github.io${BASE}`;
/* ESPAÇOS E VÍRGULAS NO NOME DE UM FICHEIRO PARTEM O `srcset`.
   ---------------------------------------------------------------------------
   O `srcset` separa os candidatos por vírgula e o endereço da largura por
   espaço. Uma fotografia chamada «Cópia de Cópia de Stock-480.webp» faz o
   browser ler «/assets/fotos/Cópia» como endereço e «de», «Cópia», «de» como
   descritores de largura; o candidato é deitado fora inteiro, sem erro nenhum à
   vista — fica só a servir o `src`, que é a versão grande. Há uma no stand (o
   Nissan Patrol) e nomes assim chegam do telemóvel a toda a hora: «WhatsApp
   Image 2026-09-11 at 10.22.33.jpeg». Codifica-se à saída, num sítio só, para
   não haver endereço nenhum do site que dependa do nome que a foto trouxe. */
const codificar = (p) => String(p).replace(/ /g, '%20').replace(/,/g, '%2C');
const u = (p = '') => codificar((BASE + '/' + String(p).replace(/^\//, '')).replace(/\/{2,}/g, '/'));

/* (A «hora da última publicação» no rodapé saiu a 9 nov 2026, a pedido do
   Renato: a lei não a pede, e o painel já diz ao dono «Publicado ✓» quando a
   página nova está no ar.) */
const abs = (p = '') => codificar(SITE.replace(/\/$/, '') + '/' + String(p).replace(/^\//, ''));

/* O PAINEL (backoffice), desde out 2026: onde o stand grava as viaturas, os
   dados do stand e as fotografias. Um endereço só, para a ligação «Gestão»
   do rodapé e para o /fotos/ que lá leva. Até à troca era o Pages CMS. */
const PAINEL = 'https://backoffice.lrmotorsautomoveis.pt/';

/* Sufixo de versão nos ficheiros que mudam. Sem isto, o browser de quem já
   visitou fica com o CSS antigo depois de o cliente publicar uma alteração —
   e a página aparece meio partida sem ninguém perceber porquê. */
function versao(caminho) {
  try {
    const h = createHash('sha1').update(readFileSync(join(RAIZ, caminho))).digest('hex').slice(0, 8);
    return u(caminho) + '?v=' + h;
  } catch { return u(caminho); }
}

/* ------------------------------------------------------------- utilitários */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* JSON DENTRO DE UM <script> (o JSON-LD e a lista das fotografias da galeria).
   O JSON.stringify não escapa o «<», e dentro de um <script> um «</script» num
   texto do dono fecha o elemento a meio e um «<!--» muda a forma como o browser
   o lê: o resto do JSON aparecia como texto na página. O «<» passa ao escape
   barra-u-003c, que para quem lê o JSON é o mesmo carácter e que o HTML não tem
   por onde ver. (Escrito em duas partes de propósito: as ferramentas de edição
   trocam o escape inteiro pelo próprio «<», e aí isto deixava de escapar fosse o
   que fosse, sem erro nenhum.) */
const jsonNoScript = (x) => JSON.stringify(x).replace(/</g, '\\' + 'u003c');
const temTexto = (x) => typeof x === 'string' && x.trim() !== '';

/* -------------------------------------------------- os contactos do stand */
/* OS TELEFONES, como o site os mostra: só os que existem — sem o telefone 2 não
   fica uma linha vazia em lado nenhum — e cada um com a nota do custo da
   chamada da rede DELE, junto do número e com a mesma visibilidade (DL 59/2021).
   A rede sai do próprio número (notaDaChamada, nas regras): um fixo diz «rede
   fixa», um telemóvel «rede móvel». Até 1 out 2026 a nota estava escrita à mão
   em todos os sítios, sempre «rede móvel», e por isso um fixo não se podia pôr.

   Um número que não seja nem uma coisa nem outra PÁRA a construção: o site não
   sabe que nota escrever, e uma nota errada é pior do que não publicar. A guarda
   do CI e o painel recusam-no antes; isto é para quem corra o gerador à mão. */
const TELEFONES = [1, 2].flatMap((n) => {
  const numero = def.contactos[`telefone_${n}`];
  const texto = def.contactos[`telefone_${n}_texto`];
  if (n > 1 && !temTexto(numero) && !temTexto(texto)) return [];
  const nota = typeof numero === 'string' ? notaDaChamada(numero.trim()) : null;
  if (!nota || !temTexto(texto)) {
    console.error(`\nERRO: o telefone ${n} (Dados do stand › Contactos) não se pode publicar: ${umaLinha(`${JSON.stringify(numero ?? null)} / ${JSON.stringify(texto ?? null)}`)}.`);
    console.error('«Só dígitos» tem de ser um telemóvel (91, 92, 93, 96…) ou um fixo (2…) português, de 9 algarismos, e «como aparece» tem de estar');
    console.error('preenchido: o site escreve junto de cada número o custo da chamada para a rede dele, e assim não sabe qual é.\n');
    process.exit(1);
  }
  return [{ numero: numero.trim(), texto: texto.trim(), internacional: `+351${numero.trim()}`, href: `tel:+351${numero.trim()}`, nota }];
});
const TELEFONE_1 = TELEFONES[0];
/* «Telefones: 961 053 363 (Chamada para a rede móvel nacional) e 916 228 513
   (Chamada para a rede móvel nacional)», em texto corrido (os Termos). A nota vai
   a seguir a CADA número, mesmo que dois sejam da mesma rede e ela se repita:
   nunca uma só para vários, que deixa um deles sem a informação do custo da
   chamada (DL 59/2021, art. 3.º). */
const TELEFONES_EM_TEXTO = `${TELEFONES.length > 1 ? 'Telefones' : 'Telefone'}: ${TELEFONES
  .map((t) => `${t.texto} (${t.nota})`).join(' e ')}`;

/* O WhatsApp vai num endereço (wa.me/…), codificado: um valor estranho num
   commit à mão não sai do atributo. */
const WHATSAPP = String(def.contactos.whatsapp ?? '').trim();
const waMe = (mensagem) => `https://wa.me/${encodeURIComponent(WHATSAPP)}${mensagem ? `?text=${encodeURIComponent(mensagem)}` : ''}`;

/* O email esteve sempre no backoffice e nunca chegou ao site. Aparece quando é
   um email (emailValido, nas regras): nos Contactos, no rodapé, nos Termos e no
   JSON-LD. Vazio ou mal escrito, não aparece em lado nenhum. */
const EMAIL = emailValido(def.contactos.email) ? def.contactos.email.trim() : '';

/* A morada numa linha: o mapa embutido, e o «Como chegar» sem coordenadas. */
const MORADA_NUMA_LINHA = `${def.stand.morada}, ${def.stand.codigo_postal} ${def.stand.localidade}`;
/* As coordenadas só contam como números dentro do mapa. Sem elas, o «Como
   chegar» leva à morada e o JSON-LD não leva ponto nenhum; antes, um valor em
   falta dava «destination=undefined,undefined» e um texto ia tal e qual para o
   endereço. */
const coordenada = (x, max) => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max ? x : null);
const LATITUDE = coordenada(def.stand.latitude, 90);
const LONGITUDE = coordenada(def.stand.longitude, 180);
const TEM_COORDENADAS = LATITUDE !== null && LONGITUDE !== null;
const COMO_CHEGAR = `https://www.google.com/maps/dir/?api=1&destination=${TEM_COORDENADAS ? `${LATITUDE},${LONGITUDE}` : encodeURIComponent(MORADA_NUMA_LINHA)}`;
/* O link do Google Maps que o dono copiou. Se não for um https:// (vazio, mal
   colado, ou um «javascript:» de um commit à mão), um feito da morada: o link
   do rodapé e o botão «Abrir no Google Maps» nunca ficam sem destino. */
const LINK_DO_MAPA = urlHttps(def.stand.mapa) ? def.stand.mapa.trim() : `https://www.google.com/maps?q=${encodeURIComponent(MORADA_NUMA_LINHA)}`;
/* As redes: só um endereço https:// chega a um link ou ao JSON-LD (o mesmo
   teste das regras). As outras não aparecem. */
const redeSocial = (x) => (urlHttps(x) ? x.trim() : '');
const REDES = { instagram: redeSocial(def.redes.instagram), facebook: redeSocial(def.redes.facebook), tiktok: redeSocial(def.redes.tiktok) };

/* «Onde estamos (texto livre)», dos Textos do site, é o sítio da frase do
   rodapé de todas as páginas («Stand em …, com oficina própria.»). Estava
   escrito à mão e o campo não chegava a lado nenhum. Vazio, diz-se a
   localidade e o distrito do stand. */
const ONDE_ESTAMOS = temTexto(def.textos.locais) ? def.textos.locais.trim()
  : [def.stand.localidade, def.stand.distrito].filter(temTexto).join(', ');
/* As linhas do horário que o site mostra: uma linha toda vazia (sem dias nem
   horas) não aparece — ficava uma linha em branco na lista. */
const HORARIO = (Array.isArray(def.horario) ? def.horario : [])
  .filter((h) => h && typeof h === 'object' && (temTexto(h.dias) || temTexto(h.horas)));
/* O horário que o Google lê (o openingHoursSpecification do JSON-LD do stand). */
const HORARIO_GOOGLE = lerHorario(def.horario).especificacao;
/* «4730-251 Vila Verde, Braga», já escapado: sem o distrito, não fica uma
   vírgula solta no fim. */
const localidadeDoStand = () => [`${esc(def.stand.codigo_postal)} ${esc(def.stand.localidade)}`, temTexto(def.stand.distrito) ? esc(def.stand.distrito) : '']
  .filter(Boolean).join(', ');

const nEuro = (n) => new Intl.NumberFormat('pt-PT').format(n) + ' €';
/* Sem preço publicado não se inventa nem se escreve 0: diz-se que é sob
   consulta. Quando há preço, ele é final e com impostos incluídos — é o que
   o DL 138/90 exige a quem anuncia preços. */
const temPreco = (v) => typeof v.preco === 'number' && v.preco > 0;
const precoTexto = (v) => temPreco(v) ? nEuro(v.preco) : 'Sob consulta';
/* A PROMOÇÃO À VISTA (regras.mjs, promocaoDe): só dentro das datas, no dia em
   que o site se gera; o site.js tira-a no dia a seguir ao fim, sem esperar por
   outra publicação (tudo o que leva data-promo-fim). */
const HOJE = new Date();
const promoAtiva = (v) => { const p = temPreco(v) ? promocaoDe(v, HOJE) : null; return p && p.ativa ? p : null; };
const isoDia = (d) => d.toISOString().slice(0, 10);
const diaPt = (d) => isoDia(d).split('-').reverse().join('/');
const precoAntes = (v) => { const p = promoAtiva(v); return p ? ` <s class="preco-antes" data-promo-fim="${isoDia(p.fim)}">${esc(nEuro(p.antes))}</s>` : ''; };

/* A GARANTIA DE UMA VIATURA, como o site a diz (auditoria legal de out 2026).
   ---------------------------------------------------------------------------
   Três campos no painel. O «garantia» é texto livre e é do dono — trazia «3
   anos», «36 meses» e «18 meses» ao mesmo tempo que a descrição dizia «Garantia
   de 18 meses incluída no preço!». Agora a garantia LEGAL é uma de duas frases
   (GARANTIAS_LEGAIS), e a da MARCA (garantia_fabrica) é um texto curto do dono.
   Sem nenhuma das duas, o site mostra o texto livre como sempre mostrou. Os
   valores existentes não se tocam: são do cliente, e a escolha é dele.

   O SELO (o cartão e o topo da ficha) leva a garantia da marca — a de
   fábrica, ou a de um programa como o Spoticar do Peugeot 2008 —, até à
   primeira vírgula ou parêntese: é um extra da marca, e diz-se sem «legal».
   Sem ela, os 18 meses têm selo, «Garantia de 18 meses» (o Luís, 9 nov 2026:
   «podia estar como no início»): são a garantia reduzida por acordo, menos do
   que a lei dá. Os 3 anos só do stand não têm: «Garantia de 3 anos» num selo
   seria a garantia da lei anunciada como vantagem do stand (DL 57/2008, art.
   8.º), e ele não quer o «legal». Ficam na linha da ficha.

   A LINHA «Garantia» da ficha diz a da marca, quando há — é a única que o site
   mostra; a legal do stand continua a valer, mas o anúncio não tem de a dizer
   (DL 74/93: vai no papel afixado no carro). Sem ela, só o prazo da legal
   («3 anos», «18 meses»: o «por acordo» vinha do «mútuo acordo» do Luís, não
   de uma regra), ou então o texto livre. A linha já se chama «Garantia»: o
   «Garantia de» do princípio do texto não se repete. */
const PRAZO_GARANTIA_LEGAL = { [GARANTIAS_LEGAIS[0]]: '3 anos', [GARANTIAS_LEGAIS[1]]: '18 meses' };
function garantiaDe(v) {
  const legal = GARANTIAS_LEGAIS.includes(String(v.garantia_legal ?? '').trim()) ? String(v.garantia_legal).trim() : '';
  const f = String(v.garantia_fabrica ?? '').trim();
  const marca = !f || /legal|conformidade/i.test(f) ? ''
    : RE_GARANTIA_FABRICA.test(f) ? `Garantia de fábrica até ${f}`
    : /garantia/i.test(f) ? f : /^\d/.test(f) ? `Garantia de ${f}` : `Garantia ${f}`;
  const g = String(v.garantia || '').trim();
  const livre = !g ? '' : /^\d+$/.test(g) ? `Garantia ${g} meses` : (/garantia/i.test(g) ? g : `Garantia ${g}`);
  const semPrefixo = (t) => t.replace(/^garantia\s+(?:de\s+)?(?=\d)/i, '');
  const selo = marca ? marca.split(/\s*[,(]/)[0].trim() : legal === GARANTIAS_LEGAIS[1] ? 'Garantia de 18 meses' : '';
  const linha = marca ? semPrefixo(marca) : legal ? PRAZO_GARANTIA_LEGAL[legal] : livre ? semPrefixo(livre) : '';
  return { legal, marca, livre, selo, linha };
}

/* Só um número dá quilómetros: um texto num commit à mão saía «NaN km». */
const nKm = (n) => (typeof n === 'number' && Number.isFinite(n) ? new Intl.NumberFormat('pt-PT').format(n) + ' km' : null);

/* Texto que o cliente escreve num campo de várias linhas do backoffice.
   ---------------------------------------------------------------------------
   Estava a ser posto dentro de um único <p>, e em HTML uma mudança de linha
   não passa de um espaço: uma descrição escrita com parágrafos e uma lista de
   extras — como as que o cliente copia do Standvirtual — saía toda seguida,
   num bloco de texto de dez linhas sem uma pausa. Foi o que ele reportou.

   Aqui: uma linha em branco separa parágrafos, uma mudança de linha simples
   fica <br>, e o que estiver entre dois asteriscos aparece a negrito (o mesmo
   que já se faz no aviso da visita).

   A ordem importa. Escapa-se PRIMEIRO — senão um `<` escrito pelo cliente
   passaria a marcação — e só depois se acrescenta o HTML que queremos. */
function textoRico(bruto) {
  /* Os separadores de linha do Unicode já vêm normalizados de limparCampos();
     aqui trata-se só do `\r` do Windows. */
  const s = String(bruto ?? '').replace(/\r\n?/g, '\n').trim();
  if (!s) return '';
  return s.split(/\n{2,}/).map((paragrafo) => `<p>${
    esc(paragrafo)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>')
  }</p>`).join('');
}

/* OS QUATRO ESTADOS DE UMA VIATURA, num sítio só.
   ---------------------------------------------------------------------------
   A reserva já foi um interruptor à parte do estado, e isso permitia estados
   impossíveis: um carro reservado E vendido ao mesmo tempo. Havia uma regra
   escrita a dizer qual mandava. Agora são quatro valores de UMA lista, e a
   contradição deixou de se poder exprimir.

   `brevemente` é uma viatura que ainda não chegou: aparece na listagem, com
   etiqueta, mas não se anuncia como disponível — ao Google vai `PreOrder`, que
   é o que schema.org tem para isto. */
const ESTADOS = {
  disponivel: { rotulo: 'À venda', schema: 'InStock' },
  reservado: { rotulo: 'Reservado', schema: 'LimitedAvailability' },
  brevemente: { rotulo: 'Brevemente', schema: 'PreOrder' },
  vendido: { rotulo: 'Vendido', schema: 'SoldOut' },
};
/* Um estado que não esteja na lista conta como à venda: é o que menos estraga
   se alguém escrever à mão no ficheiro uma palavra que o backoffice não oferece. */
/* Um estado que o site não conhece vale «à venda» — é o que menos estraga: a
   viatura aparece na listagem como qualquer outra em vez de desaparecer. Mas
   passa a avisar. O backoffice só deixa escolher da lista, por isso isto só
   acontece se alguém editar o JSON à mão ou se um estado for renomeado aqui e
   os dados ficarem para trás; nesse caso o site continuaria a publicar como
   disponível uma viatura vendida, e ninguém dava por ela. */
/* Object.hasOwn e não ESTADOS[v.estado]: um estado «constructor» ou «toString»
   encontrava o que o objecto herda, passava por estado conhecido, e a ficha
   saía com «undefined» no selo e no schema.org. */
const estadoConhecido = (e) => typeof e === 'string' && Object.hasOwn(ESTADOS, e);
const estadoDe = (v) => (estadoConhecido(v.estado) ? v.estado : 'disponivel');
for (const v of todas) {
  if (v.estado != null && v.estado !== '' && !estadoConhecido(v.estado)) {
    console.warn(umaLinha(`  !! "${v.marca} ${v.modelo}" tem estado "${v.estado}", que não existe — fica à venda`));
  }
}
const estaVendida = (v) => estadoDe(v) === 'vendido';
const estaReservada = (v) => estadoDe(v) === 'reservado';
const eBrevemente = (v) => estadoDe(v) === 'brevemente';

const publicadas = todas.filter((v) => v.publicado !== false);
const aVenda = publicadas.filter((v) => !estaVendida(v));

/* Os tipos que existem mesmo em stock, para o rodapé não oferecer categorias
   vazias. O rótulo é o plural por que se lhes chama na navegação. */
/* Aviso de visita noutro local — o stand mostra viaturas em Vila do Conde com
   marcação. Sai das definições e aparece nos três sítios onde alguém pensa
   «isso é longe»: a secção de visitar, a página de contactos e a ficha da
   viatura, ao pé dos botões. Vazio, não aparece em lado nenhum. */

const avisoVisita = (def.textos.aviso_visita || '').trim();
/* O texto aceita **negrito**, e é a única forma honesta de o cliente realçar o
   local sem eu fixar «Vila do Conde» no código — amanhã pode ser outro sítio.
   Escapa-se PRIMEIRO e só depois se converte, senão um `<` escrito no
   backoffice passava a marcação. */
const notaVisita = (classe = '') => avisoVisita
  ? `<p class="nota-visita ${classe}">${ic.pin}<span>${
      esc(avisoVisita).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    }</span></p>` : '';

const ROTULO_TIPO = { carro: 'Carros', mota: 'Motos', 'off-road': 'Off-road' };
const tiposEmStock = [...new Set(aVenda.map((v) => v.tipo).filter(Boolean))]
  /* Object.hasOwn: com um tipo «__proto__» o rótulo era o protótipo, e a
     ordenação a seguir rebentava (o gerador parava a publicação inteira). */
  .map((t) => ({ valor: t, rotulo: Object.hasOwn(ROTULO_TIPO, t) ? ROTULO_TIPO[t] : String(t) }))
  .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt'));
const vendidas = publicadas.filter((v) => estaVendida(v));

const titulo = (v) => [v.marca, v.modelo].filter(Boolean).join(' ');
const tituloLongo = (v) => [v.marca, v.modelo, v.versao].filter(Boolean).join(' ');

/* DUAS PASTAS, e a razão é o backoffice.
   ---------------------------------------------------------------------------
   assets/veiculos/ é a BIBLIOTECA: só o que o cliente carrega, um ficheiro por
   fotografia, e é a única que o Pages CMS mostra. assets/fotos/ é o que o
   scripts/otimizar-imagens.py gera — as três larguras de cada fotografia, no
   mesmo caminho relativo —, e é de lá que o site serve. (O cartão de partilha
   é a excepção: está num sítio fixo, assets/fotos/partilha/<slug>.jpg, um por
   viatura e não um por fotografia — ver cartaoDe(), mais abaixo.)

   Estiveram juntas até 11/9/2026, e o cliente queixou-se de ver «até 4
   repetições da mesma foto» ao escolher: via o original mais as três variantes,
   iguais na miniatura, e escolhia à sorte. Um anúncio ficou com metade das
   fotos em «-480» e uma fotografia escolhida duas vezes, que saía repetida na
   galeria.

   Os caminhos gravados pelo backoffice apontam para a BIBLIOTECA; quem os
   traduz para as variantes é isto. Os que ficaram gravados na forma antiga
   (`...-1600.webp`) continuam a funcionar: tira-se o sufixo de largura e o
   resultado é o mesmo. */
const BIBLIOTECA = 'assets/veiculos';
const DERIVADAS = 'assets/fotos';
/* O que pode sair destas duas pastas para o site: só imagens — ver
   publicavel(), mais abaixo. */
const IMAGEM_PUBLICAVEL = /\.(?:jpe?g|png|webp)$/i;
const pastaDerivada = (rel) =>
  rel === BIBLIOTECA || rel.startsWith(BIBLIOTECA + '/') ? DERIVADAS + rel.slice(BIBLIOTECA.length) : rel;
const ficheirosDe = (rel) => (existsSync(join(RAIZ, rel)) ? readdirSync(join(RAIZ, rel)) : []);

/* O CARTÃO DE PARTILHA É DE UMA VIATURA, NÃO DE UMA PASTA.
   ---------------------------------------------------------------------------
   É o `og:image`: a imagem que o WhatsApp, o Facebook e o Instagram mostram
   quando alguém partilha o link do anúncio, e é assim que este stand vende.
   Vem em JPEG e não em WebP porque as pré-visualizações do WhatsApp não
   mostram WebP — é a única imagem do site em JPEG.

   Esteve um por PASTA, feito da fotografia primeira por ordem alfabética, e
   isso não é a capa: é só o nome do ficheiro. Duas consequências, as duas
   reais em 11/9/2026. O Polaris tinha a capa trocada porque o cliente
   reordenou as fotografias e o nome ficou para trás. E os dois carros cujas
   fotografias estão soltas na raiz da biblioteca — o Ford Puma e o Nissan
   Patrol — partilhavam o MESMO cartão, feito de uma fotografia que não é de
   nenhum dos dois: partilhar o Puma no WhatsApp mostrava outro carro.

   Agora é um por viatura, feito da PRIMEIRA fotografia da lista, que é a capa
   que o cliente escolhe arrastando no backoffice. Quem o escreve é o
   scripts/otimizar-imagens.py, em assets/fotos/partilha/<slug>.jpg. Enquanto
   não existir — viatura acabada de carregar antes de a publicação correr —
   cai-se no cartão do logótipo, que é melhor do que uma partilha sem imagem. */
const cartaoDe = (v) => {
  const rel = `${DERIVADAS}/partilha/${v.slug}.jpg`;
  return existsSync(join(RAIZ, rel)) ? abs(rel) : undefined;
};

/* Constrói o srcset a partir das variantes que EXISTEM em disco. O pipeline de
   imagens gera -480/-960/-1600; se um dia faltar uma, o site não parte. */
function fotos(v) {
  const dir = `${BIBLIOTECA}/${v.slug}`;
  const pasta = join(RAIZ, dir);
  const existentes = existsSync(pasta) ? readdirSync(pasta) : [];

  /* A lista vem do JSON (é a ordem que o cliente definiu no backoffice). Se
     ainda não houver lista, cai para o que estiver na pasta, por nome.
     Aqui lê-se a BIBLIOTECA, onde só há fotografias: o cartão de partilha vive
     em assets/fotos/partilha/ e não tem como entrar na galeria. */
  let caminhos = Array.isArray(v.fotos) && v.fotos.length
    ? v.fotos
    : [...new Set(existentes.map((f) => f.replace(/-(?:480|960|1600)\.webp$/, '')))]
        .sort().map((b) => `${dir}/${b}`);

  /* Uma foto apagada na biblioteca do backoffice deixa a lista do JSON a
     apontar para um ficheiro que já não existe, e o site passa a servir uma
     imagem partida. Aconteceu: o cliente apagou as variantes da quinta foto do
     Peugeot 2008 enquanto experimentava a biblioteca.

     Salta-se em vez de falhar a construção de propósito. Falhar deixaria o
     cliente sem publicar nada por causa de uma fotografia; assim o site fica
     certo, com menos uma foto, e o aviso fica no registo da Action. */
  /* Cada caminho da lista, resolvido nas duas pastas de uma vez: a fotografia
     na biblioteca e as variantes em assets/fotos/. É a mesma conta para o teste
     de existência e para as URLs, por isso faz-se uma vez só. */
  const resolver = (c) => {
    const limpo = String(c).replace(/^\/+/, '');
    const nome = limpo.split('/').pop();
    /* A pasta é a do ficheiro, seja qual for aquela em que o backoffice o tenha
       gravado — não se assume a pasta da viatura. */
    const pastaRel = limpo.includes('/') ? limpo.slice(0, limpo.lastIndexOf('/')) : dir;
    /* Tira a extensão e um eventual sufixo de largura: tanto serve
       "IMG_4821.jpg" acabado de carregar como "01-1600.webp", que é a forma
       antiga, de quando as variantes viviam ao lado do original. */
    const base = nome.replace(/\.[a-z0-9]+$/i, '').replace(/-(?:480|960|1600)$/, '');
    const geradas = ficheirosDe(pastaDerivada(pastaRel));
    const larguras = [480, 960, 1600].filter((w) => geradas.includes(`${base}-${w}.webp`));
    /* O original só interessa enquanto não houver variantes — ver abaixo. */
    const naBiblioteca = ficheirosDe(pastaRel).find((f) => f === nome || f.replace(/\.[a-z0-9]+$/i, '') === base);
    return { limpo, pastaRel, base, larguras, naBiblioteca };
  };

  caminhos = caminhos.filter((c) => {
    const { limpo, larguras, naBiblioteca } = resolver(c);
    const ha = larguras.length > 0 || Boolean(naBiblioteca);
    if (!ha) console.warn(umaLinha(`  !! ${v.slug}: a foto ${limpo} está na lista mas não existe — ignorada`));
    /* Sem variantes, a galeria serviria o ficheiro da biblioteca — e se ele
       não for uma imagem que o site publica (um .heic, que o Pillow da
       publicação não lê; ou outra coisa com o mesmo nome), o publicavel()
       deixa-o fora do _site e a página ficava com uma imagem partida, a
       capa incluída. Salta-se, como a que não existe: o cartão de partilha
       já saltava (é a mesma fotografia, a capa e o cartão). */
    else if (!larguras.length && !IMAGEM_PUBLICAVEL.test(naBiblioteca)) {
      console.warn(umaLinha(`  !! ${v.slug}: a foto ${limpo} não é uma imagem que o site publique — ignorada`));
      return false;
    }
    return ha;
  });

  return caminhos.map((c) => {
    const { pastaRel, base, larguras, naBiblioteca } = resolver(c);
    if (!larguras.length) {
      /* Sem variantes geradas ainda: serve-se o ficheiro da biblioteca tal como
         está, para a foto aparecer à mesma enquanto a Action não corre. É o
         único caso em que um original chega ao visitante. */
      const url = u(`${pastaRel}/${naBiblioteca}`);
      return { src: url, srcset: '', srcCartao: url, srcsetCartao: '' };
    }
    const url = (w) => u(`${pastaDerivada(pastaRel)}/${base}-${w}.webp`);
    return {
      src: url(larguras.at(-1)),
      srcset: larguras.map((w) => `${url(w)} ${w}w`).join(', '),
      srcsetCartao: larguras.filter((w) => w <= 960).map((w) => `${url(w)} ${w}w`).join(', '),
      srcCartao: url(larguras.includes(960) ? 960 : larguras[0]),
    };
  });
}


/* ----------------------------------------------------------------- ícones */
const ic = {
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  km: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12l4-3M12 7v1"/></svg>',
  gota: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.7S5.5 9.4 5.5 14a6.5 6.5 0 0 0 13 0C18.5 9.4 12 2.7 12 2.7Z"/></svg>',
  caixa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4v16M12 4v16M18 4v16M4 8h16"/></svg>',
  raio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
  foto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12" r="3.2"/><path d="M8 5l1.5-2h5L16 5"/></svg>',
  seta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  tel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.2a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>',
  zap: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm5.8 14.13c-.25.69-1.45 1.32-2 1.4-.51.08-1.16.11-1.87-.12-.43-.14-.98-.32-1.69-.63-2.98-1.29-4.92-4.28-5.07-4.48-.15-.2-1.21-1.61-1.21-3.07S6.76 7.1 7.02 6.8c.26-.29.56-.36.75-.36l.54.01c.17.01.41-.7.64.49.24.58.81 2.03.88 2.18.07.15.12.32.02.52-.1.2-.15.32-.29.49l-.44.51c-.15.15-.3.31-.13.61.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.15.46.12.63-.7.17-.2.73-.85.92-1.14.2-.29.39-.24.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.69-.18 1.38Z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10.5c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10.3" r="3"/></svg>',
  relogio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 1.9"/></svg>',
  escudo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-3.4 8-9.6V5.3l-8-3-8 3v7.1C4 18.6 12 22 12 22Z"/><path d="m9 12 2 2 4-4"/></svg>',
  chave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.8 12.2 8-8M17 4l3 3M14.5 6.5l2.5 2.5"/></svg>',
  ferramenta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4.5 4.5 0 0 0 5.9 5.9l-8.4 8.4a2.6 2.6 0 0 1-3.7-3.7Z"/><path d="m18 2 4 4-2.5 2.5-4-4Z"/></svg>',
  cartao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20"/></svg>',
  troca: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  esq: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  cima: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  dir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  filtro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8Z"/></svg>',
  fb: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06C2 17.08 5.66 21.24 10.44 22v-7.02H7.9v-2.92h2.54V9.85c0-2.52 1.5-3.91 3.77-3.91 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.78-1.63 1.57v1.89h2.78l-.44 2.92h-2.34V22C18.34 21.24 22 17.08 22 12.06Z"/></svg>',
  ig: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41-.56-.22-.96-.48-1.38-.9-.42-.42-.68-.82-.9-1.38-.16-.42-.36-1.06-.41-2.23C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.42 2.17 8.8 2.16 12 2.16Zm0 5.68a4.16 4.16 0 1 0 0 8.32 4.16 4.16 0 0 0 0-8.32Zm0 6.86a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4Zm5.3-7.02a.97.97 0 1 1-1.94 0 .97.97 0 0 1 1.94 0Z"/></svg>',
  email: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.6 5.8a5 5 0 0 1-1.4-3.3h-3.2v13a2.6 2.6 0 1 1-2.6-2.6c.27 0 .53.04.78.12V9.7a5.9 5.9 0 0 0-.78-.05 5.85 5.85 0 1 0 5.85 5.85V8.9a8.2 8.2 0 0 0 4.75 1.52V7.2a4.9 4.9 0 0 1-3.4-1.4Z"/></svg>',
};

/* ================================================================= partes */
const logoSVG = readFileSync(join(RAIZ, 'assets/img/logo.svg'), 'utf8')
  .replace(/<\?xml[^>]*\?>\s*/, '').trim();

/* GORRO DE NATAL NO LOGÓTIPO. O Luís mandou, a 21 nov 2026, o logótipo com um
   gorro de Pai Natal: «Dará para colocar este logo no site». O gorro é o da
   imagem dele, recortado com o fundo transparente (assets/img/gorro-natal.webp),
   e não o logótipo inteiro: o desenho do logótipo continua a ser o logo.svg, nítido
   e na cor do CSS (azul na barra, branco no rodapé).

   Vai DENTRO do SVG, na posição em que ele o pôs — a aba assente no tejadilho do
   carro, o pompom pendurado à frente —, medida sobrepondo a imagem dele ao logo.svg
   (o carro coincide a 84 %). GORRO é o tamanho dele, em unidades do viewBox, e ABA
   o ponto da aba que assenta no tejadilho: é à volta desse ponto que o gorro
   encolhe, para continuar sentado no carro. Fica fora da caixa do SVG (o CSS dá
   `overflow: visible`), por isso o logótipo não encolhe nem sai do sítio.

   Até ao dia GORRO_NATAL_ATE, inclusive: no dia a seguir o gerador deixa de o
   pôr, e o site.js tira-o mesmo sem nova publicação (data-promo-fim, como as
   promoções). Era até ao Dia de Reis; saiu a 1 de janeiro de 2027, a pedido do
   Renato («o Natal já passou»). No próximo Natal, é só mudar a data. */
const GORRO_NATAL_ATE = '2026-12-31';
const GORRO = { x: 66.29, y: 87.05, w: 117.76, h: 91.27 };
const ABA = [143.82, 141.22];
function logoComGorro(escala) {
  if (isoDia(HOJE) > GORRO_NATAL_ATE) return logoSVG;
  const [ax, ay] = ABA;
  const n = (v) => +v.toFixed(2);
  const gorro = `<image class="gorro-natal" data-promo-fim="${GORRO_NATAL_ATE}" href="${versao('assets/img/gorro-natal.webp')}"`
    + ` x="${n(ax + escala * (GORRO.x - ax))}" y="${n(ay + escala * (GORRO.y - ay))}"`
    + ` width="${n(escala * GORRO.w)}" height="${n(escala * GORRO.h)}" preserveAspectRatio="none" pointer-events="none"/>`;
  return logoSVG.replace(/<\/svg>$/, `${gorro}</svg>`);
}
/* A 80 % do gorro da imagem dele, na barra e no rodapé: ao tamanho dele subia mais
   33 px acima do logótipo e o cimo do ecrã cortava-o, e no rodapé do telemóvel o
   pompom saía pela esquerda. Assim espreita 6 a 10 px por cima da cápsula. */
const logoNatal = logoComGorro(0.8);

/* Logótipos dos fabricantes, embutidos no HTML a partir de assets/img/marcas/.
   Embutidos e não em <img> de propósito: só assim é que o `currentColor` os
   deixa herdar a cor do CSS, e a faixa fica monocromática em vez de uma colecção
   de logos coloridos com qualidades diferentes.

   No backoffice a marca é TEXTO LIVRE — o cliente pode escrever "Citroën",
   "citroen" ou uma marca que nunca vimos. Daí a normalização, e daí haver
   sempre um recurso: quem não tiver ficheiro aparece com o nome em forma de
   letra. Ver assets/img/marcas/PROVENIENCIA.md. */
const chaveMarca = (nome) => String(nome)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '') /* Citroën -> Citroen */
  .toLowerCase().replace(/[^a-z0-9]/g, '');         /* Mercedes-Benz -> mercedesbenz */

/* Guarda-se o viewBox e o interior de cada ficheiro em separado, para os
   logótipos irem uma única vez para a página, dentro de um sprite de
   <symbol>, e os cartões só os referenciarem com <use>. Sem isto o desenho do
   leão da Peugeot sozinho tem 10 KB e a faixa repete cada marca quatro vezes. */
/* Um Map, e não um objecto: a marca é texto livre, e «Constructor» (a chave
   fica «constructor») encontrava num objecto a função que ele herda — o
   logótipo saía partido, com viewBox="undefined". */
const logosMarcas = (() => {
  const dir = join(RAIZ, 'assets/img/marcas');
  const mapa = new Map();
  if (!existsSync(dir)) return mapa;
  readdirSync(dir).filter((f) => f.endsWith('.svg')).forEach((f) => {
    const cru = readFileSync(join(dir, f), 'utf8').replace(/<\?xml[^>]*\?>\s*/, '').trim();
    const vb = /viewBox="([^"]+)"/.exec(cru);
    const dentro = cru.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim();
    if (!vb || !dentro) return;
    mapa.set(chaveMarca(f.replace(/\.svg$/, '')), { viewBox: vb[1], dentro });
  });
  return mapa;
})();

function logoMarca(nome) {
  return logosMarcas.get(chaveMarca(nome)) || null;
}

/* O sprite só leva as marcas que estão de facto em stock. */
function spriteMarcas(marcas) {
  const usados = marcas.map((m) => [chaveMarca(m), logoMarca(m)]).filter(([, l]) => l);
  if (!usados.length) return '';
  const vistos = new Set();
  const simbolos = usados.filter(([k]) => !vistos.has(k) && vistos.add(k))
    .map(([k, l]) => `<symbol id="m-${k}" viewBox="${l.viewBox}" fill="currentColor">${l.dentro}</symbol>`)
    .join('');
  return `<svg class="sprite-marcas" aria-hidden="true" focusable="false">${simbolos}</svg>`;
}

/* Primeira letra da marca, para o monograma de quem não tem logótipo. */
const inicial = (nome) => (String(nome).trim()[0] || '?').toUpperCase();

/* Tamanho de cada logótipo na faixa, normalizado por ÁREA e não por altura.
   Emblemas e wordmarks têm proporções muito diferentes — do 1:1 do Audi ao 5,8:1
   do «JAGUAR» — e nenhuma das duas normalizações óbvias funciona: dar-lhes a
   mesma ALTURA deixa os wordmarks enormes ao lado dos emblemas, e dar-lhes a
   mesma LARGURA esmaga-os a três ou quatro píxeis de altura.

   Área igual (a de um quadrado de 32 px) resolve: cada logótipo ocupa a mesma
   mancha visual, seja qual for a forma. Para uma razão r, w = √(A·r) e
   h = √(A/r). O tecto de largura evita que o mais largo de todos passe do dobro
   de um emblema, à custa de perder um pouco de área. */
const AREA_LOGO = 32 * 32;
const LARG_MAX_LOGO = 64;
function medidaLogo(viewBox) {
  const [, , w, h] = String(viewBox).split(/\s+/).map(Number);
  const r = (w && h) ? w / h : 1;
  let lw = Math.sqrt(AREA_LOGO * r);
  let lh = Math.sqrt(AREA_LOGO / r);
  if (lw > LARG_MAX_LOGO) { lw = LARG_MAX_LOGO; lh = LARG_MAX_LOGO / r; }
  return { w: Math.round(lw * 10) / 10, h: Math.round(lh * 10) / 10 };
}

/* Faixa de marcas que desfila sozinha, com o conteúdo a correr para a esquerda.
   O movimento é uma animação de CSS sobre a pista, não JavaScript: fica mais
   suave, não gasta um temporizador e o browser trava-a sozinho quando o
   separador está escondido. O único JavaScript é o botão de parar.

   O truque do ciclo sem costura: a pista leva a MESMA fila duas vezes e
   desloca-se exactamente -50%, ou seja a largura de uma fila. Quando a animação
   dá a volta, o que está no ecrã é indistinguível do início. */
function fitaMarcas(marcas) {
  if (!marcas.length) return '';
  /* A fila TEM de ser pelo menos tão larga como o ecrã. A pista leva duas filas
     e desloca-se a largura de uma; no instante do laço, o que fica à direita é a
     segunda fila, e se ela acabar antes da margem do ecrã abre-se um buraco.
     Medido: com 12 marcas a fila tinha 2050 px e num ecrã de 2400 px sobravam
     350 px vazios. Cada cartão ocupa ~171 px, logo 24 cartões dão ~4100 px e
     cobrem até 4K. Repetir custa pouco porque os logótipos vivem num sprite. */
  const POR_FILA = 24;
  const repeticoes = Math.max(1, Math.ceil(POR_FILA / marcas.length));

  /* Cada marca conta UMA vez para o leitor de ecrã e para o teclado. Todas as
     outras cópias — as repetições dentro da fila e a fila inteira do fim — são
     decoração: levam `aria-hidden` e saem da ordem de tabulação. Sem isto, com
     12 marcas e duas repetições, o teclado passava 48 vezes por 12 marcas. */
  /* Quantas voltas ficam à vista no telemóvel.
     ---------------------------------------------------------------------------
     A faixa anda sozinha também em ecrã táctil, e para o laço fechar sem buraco
     a fila tem de ser mais larga do que o ecrã — as duas filas são iguais e
     recua-se uma largura inteira ao passar dela.

     As quatro voltas que servem um monitor largo são de mais num telemóvel: a
     arrastar via-se a mesma marca quatro vezes seguidas. Mas cortar para uma só
     deixava a fila mais estreita do que um tablet ao alto. Nove cartões (uns
     1500 px) passam qualquer ecrã táctil com folga, e com sete marcas em stock
     dá duas voltas — repete-se de sete em sete, que já não salta à vista. */
  const VOLTAS_TACTIL = Math.max(1, Math.ceil(9 / marcas.length));

  const item = (m, deco, extra) => {
    const logo = logoMarca(m);
    /* Sem logótipo vai um monograma, não o nome escrito: o nome já está na
       linha de baixo, escrevê-lo duas vezes ficava redundante — e
       «MERCEDES-BENZ» partia em duas linhas e desalinhava o cartão todo. */
    /* A medida vai no próprio elemento, calculada pelo gerador: o CSS não sabe
       fazer raízes quadradas, e é isso que a normalização por área precisa. */
    const md = logo ? medidaLogo(logo.viewBox) : null;
    const marca = logo
      ? `<span class="marca-cartao__logo"><svg viewBox="${logo.viewBox}" width="${md.w}" height="${md.h}" aria-hidden="true" focusable="false"><use href="#m-${chaveMarca(m)}"/></svg></span>`
      : `<span class="marca-cartao__logo marca-cartao__logo--sigla" aria-hidden="true">${esc(inicial(m))}</span>`;
    return `<li class="fita__item${extra ? ' fita__item--extra' : ''}"${deco ? ' aria-hidden="true"' : ''}><a class="marca-cartao" href="${esc(u('viaturas/?marca=' + encodeURIComponent(m)))}"${deco ? ' tabindex="-1"' : ''}>
        ${marca}
        <span class="marca-cartao__nome">${esc(m)}</span>
      </a></li>`;
  };

  /* A primeira passagem da primeira fila é a única real. */
  const fila = (primeira) => {
    const itens = [];
    for (let i = 0; i < repeticoes; i++) {
      marcas.forEach((m) => itens.push(item(m, !(primeira && i === 0), i >= VOLTAS_TACTIL)));
    }
    return `<ul class="fita__fila">${itens.join('')}</ul>`;
  };
  const porFila = repeticoes * marcas.length;

  /* 3 s por cartão mantém a velocidade igual (~57 px/s) quer haja 5 marcas quer
     haja 30 — se a duração fosse fixa, poucas marcas passavam a correr. */
  return `${spriteMarcas(marcas)}<div class="fita" id="fita-marcas" style="--fita-dur:${porFila * 3}s">
    <div class="fita__pista">${fila(true)}${fila(false)}</div>
  </div>`;
}

function cabecalho(pag) {
  const links = [
    ['', 'Início'], ['viaturas/', 'Viaturas'], ['servicos/', 'Serviços'],
    ['sobre/', 'Sobre nós'], ['contactos/', 'Contactos'],
  ];
  /* Dois estados diferentes, e a distinção é semântica, não decorativa:
     `page` é ESTA página, `true` é "estás dentro desta secção". Sem o segundo,
     nas fichas de cada viatura não ficava nada marcado e perdia-se a noção de
     onde se está. Não se usa `page` nessas, porque seria falso — não são a
     página da listagem. O href vazio (Início) fica de fora da regra da secção,
     senão casava com tudo. */
  const nav = (cls) => links.map(([href, txt]) => {
    let activo = '';
    if (pag === href) activo = ' aria-current="page"';
    else if (href && pag.startsWith(href)) activo = ' aria-current="true"';
    const extra = cls === 'menu__link' ? ic.seta : '';
    return `<a class="${cls}" href="${u(href)}"${activo}>${txt}${extra}</a>`;
  }).join('');

  const t1 = TELEFONE_1;
  /* Barra flutuante e arredondada, destacada das margens: logótipo à esquerda,
     navegação a seguir e o contacto à direita.

     Diferenças propositadas em relação ao stand que serviu de referência: lá o
     logótipo fica ao centro e só aparece depois de se descer na página, aqui
     está sempre à esquerda e encolhe ao descer; e o menu do telemóvel lá é uma
     gaveta de dois terços do ecrã, aqui ocupa o ecrã todo. Tudo a pedido.

     O número aparece à vista, e por isso vem com o custo da chamada colado a
     ele: onde há número tem de haver aviso (DL 59/2021).

     As duas peças vazias antes do <header> dão a cor à faixa da hora do iPhone
     (.topo__hora, no estilo.css). Têm de ficar fora dele. */
  return `<a class="saltar" href="#principal">Saltar para o conteúdo</a>
<i class="topo__hora topo__hora--vazia" aria-hidden="true"></i><i class="topo__hora topo__hora--menu" aria-hidden="true"></i>
<header class="topo" id="topo">
  <div class="topo__barra">
    <a class="marca" href="${u('')}" aria-label="LR Motors — página inicial">${logoNatal}</a>
    <nav class="topo__nav" aria-label="Principal">${nav('topo__link')}</nav>
    <div class="topo__dir">
      <span class="topo__tel">${ic.tel}
        <span><a href="${esc(t1.href)}">${esc(t1.texto)}</a>
        <small>(${esc(t1.nota)})</small></span></span>
      <a class="topo__zap" href="${esc(waMe())}" rel="noopener" aria-label="WhatsApp">${ic.zap}</a>
    </div>
    <button class="hamburger" type="button" id="btn-menu" aria-label="Abrir menu" aria-expanded="false" aria-controls="menu"><span></span></button>
  </div>
</header>
<div class="menu" id="menu" hidden>
  <div></div>
  <nav class="menu__corpo" aria-label="Menu">${nav('menu__link')}</nav>
  <div class="menu__pe">
    <p class="menu__rotulo">Fale connosco</p>
    <div class="menu__contactos">
      <a class="menu__acao" href="${esc(t1.href)}">${ic.tel}<span>Ligar</span></a>
      <a class="menu__acao" href="${esc(waMe())}" rel="noopener">${ic.zap}<span>WhatsApp</span></a>
      <a class="menu__acao" href="${u('contactos/')}">${ic.pin}<span>Onde estamos</span></a>
    </div>
    <p class="nota-chamada">${esc(t1.texto)} · (${esc(t1.nota)})</p>
  </div>
</div>`;
}

/* O Livro de Reclamações, da biblioteca legal-comum, na variante DISCRETA (a
   que o Renato escolheu, 22 out 2026): o ícone pequeno de livro e o texto, com
   a letra, o tamanho e a cor das outras ligações legais do rodapé — sem caixa,
   sem fundo — e na mesma linha delas. Nunca mais pequeno nem mais apagado do
   que as vizinhas. O ícone é o genérico da biblioteca; se a DGC publicar o
   oficial, muda-se lá. */
const LIVRO_RODAPE = legal('livro', livroReclamacoes());
/* O CSS da biblioteca (.lr-discreto e o texto só para leitores de ecrã). Vai
   inline na cabeça de cada página: é pequeno e não depende da cache da folha. */
const CSS_LIVRO = livroCss();

function rodape() {
  const e = def.empresa;
  const rede = (href, svg, nome) => href
    ? `<a class="rodape__rede" href="${esc(href)}" target="_blank" rel="noopener me" aria-label="${nome}">${svg}</a>` : '';
  /* O custo da chamada tem de aparecer junto de CADA número, com a mesma
     visibilidade — art. 3.º do DL 59/2021. Vai entre parênteses, e é o da rede
     de cada número (ver TELEFONES). Sem o telefone 2, a linha dele não existe. */
  const numero = (t) => `<li class="rodape__contacto">${ic.tel}
      <span><a href="${esc(t.href)}">${esc(t.texto)}</a>
      <small>(${esc(t.nota)})</small></span></li>`;
  const email = EMAIL ? `
          <li class="rodape__contacto">${ic.email}
      <span><a href="${esc(`mailto:${EMAIL}`)}">${esc(EMAIL)}</a></span></li>` : '';
  /* A frase da marca e onde é o stand. Sem a frase, não fica um ponto solto no
     princípio («. Stand em…»); com pontuação no fim, não se lhe junta outra. */
  const reclamo = temTexto(def.textos.reclamo) ? def.textos.reclamo.trim() : '';
  const frase = [reclamo && esc(/[.!?…]$/.test(reclamo) ? reclamo : `${reclamo}.`),
    `Stand em ${esc(ONDE_ESTAMOS)}, com oficina própria.`].filter(Boolean).join(' ');
  return `<footer class="rodape">
  <div class="envolve">
    <div class="rodape__grelha">
      <div>
        <div class="rodape__marca">${logoNatal}</div>
        <p class="rodape__texto">${frase}</p>
        <div class="rodape__redes">
          ${rede(REDES.instagram, ic.ig, 'Instagram')}
          ${rede(REDES.facebook, ic.fb, 'Facebook')}
          ${rede(REDES.tiktok, ic.tiktok, 'TikTok')}
          <a class="rodape__rede" href="${esc(waMe())}" target="_blank" rel="noopener" aria-label="WhatsApp">${ic.zap}</a>
        </div>
      </div>
      <div>
        <h3>Navegar</h3>
        <ul class="rodape__lista">
          <li><a href="${u('viaturas/')}">Todas as viaturas</a></li>
          <!-- Os tipos saem do stock e não estão escritos à mão. Estavam:
               «Carros» e «Off-road» fixos, e ao passar o stock para os anúncios
               reais — onze carros e nenhum todo-o-terreno — o link de off-road
               passou a levar a uma lista vazia. Um link do rodapé que não
               devolve nada é pior do que não existir. -->
          ${tiposEmStock.map((t) => `<li><a href="${esc(u('viaturas/?tipo=' + encodeURIComponent(t.valor)))}">${esc(t.rotulo)}</a></li>`).join('\n          ')}
          <li><a href="${u('servicos/')}">Serviços</a></li>
          <li><a href="${u('sobre/')}">Sobre nós</a></li>
        </ul>
      </div>
      <div>
        <h3>Contactos</h3>
        <ul class="rodape__lista rodape__lista--icones">
          ${TELEFONES.map(numero).join('\n          ')}${email}
          <!-- Sem a linha do «Enviar mensagem»: o WhatsApp já está no ícone das
               redes, logo abaixo, e a lista fica só com os números. -->
        </ul>
      </div>
      <div>
        <h3>Onde estamos</h3>
        <ul class="rodape__lista rodape__lista--icones">
          <li class="rodape__contacto">${ic.pin}
            <span><a href="${esc(LINK_DO_MAPA)}" target="_blank" rel="noopener">${esc(def.stand.morada)}<br>${localidadeDoStand()}</a></span></li>
          <li class="rodape__contacto">${ic.relogio}
            <span><ul class="horario">
              ${HORARIO.map((h) => `<li><span>${esc(h.dias)}</span><span>${esc(h.horas)}</span></li>`).join('')}
            </ul></span></li>
        </ul>
      </div>
    </div>

    <div class="rodape__legal">
      <p class="rodape__copy">&copy; ${new Date().getFullYear()} ${esc(e.nome_comercial)}</p>
      <ul class="rodape__links">
        <li><a href="${u('privacidade/')}">Política de privacidade</a></li>
        <li><a href="${u('termos/')}">Termos e condições</a></li>
        <li><a href="${u('garantia/')}">Garantia</a></li>
        <!-- O Livro de Reclamações (legal-comum, variante discreta): a lei pede-o
             «em local visível e de forma destacada» na página de entrada (DL
             156/2005, art. 5.º-B) — o ícone do livro marca-o entre as ligações
             legais, com a mesma letra e a mesma cor delas, e nada o tapa. -->
        <li>${LIVRO_RODAPE}</li>
        <li><a href="${u('resolucao-de-litigios/')}">Resolução de litígios</a></li>
        <!-- A barra só aparece uma vez. Sem isto, quem recusasse o mapa não tinha
             por onde voltar atrás, e a política de privacidade promete que se pode
             mudar de ideias. É um <button> e não um <a> porque não navega para
             lado nenhum — abre o painel aqui mesmo. -->
        <li><button class="rodape__botao" type="button" data-cc-abrir>Preferências</button></li>
        <!-- Entrada do painel (o backoffice). Fica à vista porque é onde o
             pessoal do stand a vai procurar; quem não tiver acesso não passa da
             entrada do painel. Leva rel=nofollow para os motores de busca não a
             seguirem como se fosse conteúdo do site. -->
        <li><a class="rodape__gestao" href="${esc(PAINEL)}"
               target="_blank" rel="noopener nofollow">Gestão</a></li>
      </ul>
    </div>
  </div>
  ${assinatura({ tom: 'preto' })}
</footer>`;
}

/* --------------------------------------------------------------- esqueleto */
function pagina({ pag = '', titulo: t, descricao, corpo, jsonld = [], og, classe = '' }) {
  const url = abs(pag);
  /* Sem `og` próprio, a partilha leva o cartão com o logótipo — branco sobre o
     navy da marca, como a tabuleta do stand. As páginas de viatura passam a
     fotografia do carro, que é o que faz sentido quando se partilha um anúncio.

     O logótipo cabe dentro do quadrado central de 630×630 de propósito: o
     WhatsApp mostra ora a pré-visualização larga, ora uma miniatura quadrada
     cortada aos lados, e assim sobrevive às duas. */
  const imagem = og ?? abs('assets/img/og.jpg');
  /* Largura e altura declaradas porque o WhatsApp precisa delas para decidir
     mostrar a pré-visualização GRANDE. Sem elas arrisca-se a miniatura pequena
     ao lado do texto, que é onde o logótipo se perde. Valem para os dois
     cartões: o do logótipo e o de cada viatura saem ambos a 1200×630 — é o
     tamanho que o otimizar-imagens.py corta (OG_TAM), e não o da fotografia. */
  const [larguraOg, alturaOg] = [1200, 630];
  return `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(t)}</title>
<meta name="description" content="${esc(descricao)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="LR Motors">
<meta property="og:locale" content="pt_PT">
<meta property="og:title" content="${esc(t)}">
<meta property="og:description" content="${esc(descricao)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(imagem)}">
<meta property="og:image:width" content="${larguraOg}">
<meta property="og:image:height" content="${alturaOg}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="${esc(og ? t : 'LR Motors — carros, motos e off-road, em Vila Verde')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#004AAD">
<link rel="icon" href="${u('favicon.ico')}" sizes="16x16 32x32 48x48">
<link rel="icon" href="${u('assets/img/icone-96.png')}" type="image/png" sizes="96x96">
<link rel="icon" href="${u('assets/img/icone-192.png')}" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${u('assets/img/apple-touch-icon.png')}">
<link rel="stylesheet" href="${versao('assets/css/estilo.css')}">
<style>${CSS_LIVRO}</style>
${jsonld.map((j) => `<script type="application/ld+json">${jsonNoScript(j)}</script>`).join('\n')}
</head>
<body class="${classe}">
${cabecalho(pag)}
<main id="principal">
${corpo}
</main>
${rodape()}

<!-- Voltar ao topo. Só aparece depois de se ter descido um ecrã inteiro — antes
     disso não serve para nada e só ocupa canto. Sai do caminho enquanto o aviso
     de cookies estiver em baixo, para não empilhar dois flutuantes no mesmo
     sítio. -->
<button class="subir" id="subir" type="button" aria-label="Voltar ao topo da página">${ic.cima}</button>

<!-- Aviso de primeira visita.
     ISTO ERA MAIOR E FOI ENCOLHIDO DE PROPÓSITO. Tinha três botões, um painel
     modal com dois interruptores, uma caixa de «mais informações» e um botão de
     fechar — maquinaria para uma decisão que é binária: carregar o mapa do
     Google, ou não. Não há mais nada para consentir, porque o site não instala
     cookie nenhum: não tem publicidade, tipos de letra externos nem embeds além
     do mapa, e as visitas contam-se sem guardar nada.

     Ficaram dois botões e nada mais. Quem quiser mudar de ideias carrega em
     «Preferências» no rodapé, que faz reaparecer esta mesma barra — em vez de
     abrir um segundo sítio, com outro desenho, para dizer a mesma coisa.

     O TEXTO DIZ A VERDADE (auditoria legal de out 2026): dizia «Utilizamos
     cookies… para melhorar a sua experiência», e o site não instala cookie
     nenhum — o que se autoriza aqui é só o mapa do Google. E os dois botões
     são iguais: um «Aceitar» a azul cheio ao lado de um «Recusar» a branco é um
     consentimento desequilibrado (Lei 41/2004, art. 5.º; RGPD, art. 7.º). -->
<div class="cc-barra" id="cc-barra" role="dialog" aria-labelledby="cc-t" aria-describedby="cc-d" hidden>
  <div class="cc-barra__corpo">
    <div class="cc-barra__texto">
      <p class="cc-barra__titulo" id="cc-t">Não usamos cookies</p>
      <p class="cc-barra__desc" id="cc-d">Só o mapa do Google precisa da sua autorização, e só carrega se a der. Pode mudar de ideias em «Preferências», no fim de cada página.</p>
    </div>
    <div class="cc-barra__acoes">
      <button class="cc-btn" type="button" id="cc-recusar">Recusar</button>
      <button class="cc-btn" type="button" id="cc-aceitar">Aceitar</button>
    </div>
  </div>
</div>

<script src="${versao('assets/js/site.js')}" defer></script>
</body>
</html>`;
}

/* ------------------------------------------------------------ dados JSON-LD */
const standLD = {
  '@context': 'https://schema.org',
  '@type': 'AutoDealer',
  '@id': abs('#stand'),
  name: def.empresa.nome_comercial,
  /* As outras formas por que o nome é escrito e procurado. «LRMotors» numa
     palavra é a que aparece no Instagram e a que muita gente escreve na busca;
     sem isto o Google não tem como saber que é a mesma entidade. */
  alternateName: ['LRMotors', 'LR Motors Vila Verde', def.empresa.denominacao_social],
  legalName: def.empresa.denominacao_social,
  vatID: 'PT' + def.empresa.nif,
  url: abs(''),
  image: abs('assets/img/stand-960.webp'),
  logo: abs('assets/img/logo.svg'),
  telephone: TELEFONE_1.internacional,
  ...(EMAIL ? { email: EMAIL } : {}),
  address: {
    '@type': 'PostalAddress',
    streetAddress: def.stand.morada,
    postalCode: def.stand.codigo_postal,
    addressLocality: def.stand.localidade,
    ...(temTexto(def.stand.distrito) ? { addressRegion: def.stand.distrito } : {}),
    addressCountry: 'PT',
  },
  ...(TEM_COORDENADAS ? { geo: { '@type': 'GeoCoordinates', latitude: LATITUDE, longitude: LONGITUDE } } : {}),
  /* O HORÁRIO SAI DOS DADOS (lerHorario, nas regras), e não daqui. Esteve
     escrito à mão — segunda a sexta 9h-19h, sábado 9h-13h — e o dono mudava o
     horário no backoffice e o Google ficava com o antigo. Uma linha que não se
     perceba fica de fora (e o dono é lembrado de como a escrever); se nenhuma
     se perceber, não vai horário nenhum, que é melhor do que um errado. */
  ...(HORARIO_GOOGLE.length ? { openingHoursSpecification: HORARIO_GOOGLE } : {}),
  sameAs: [REDES.instagram, REDES.facebook, REDES.tiktok].filter(Boolean),
  department: {
    '@type': 'AutoRepair',
    name: 'Oficina LR Motors',
    telephone: TELEFONE_1.internacional,
    address: {
      '@type': 'PostalAddress',
      streetAddress: def.stand.morada, postalCode: def.stand.codigo_postal,
      addressLocality: def.stand.localidade, addressCountry: 'PT',
    },
  },
};

/* Migalhas para o Google.
   ---------------------------------------------------------------------------
   O `item` é OBRIGATÓRIO em todas as migalhas menos a última — é o que a
   Search Console reclamou: «Campo "item" em falta (em "itemListElement")».

   A causa era `it.href ? …`. A página inicial é passada com `href: ''`, que em
   JavaScript é FALSO, e por isso a primeira migalha — «Início», a que existe em
   todas as páginas do site — saía sem `item`. Um endereço vazio é um endereço
   válido: é a raiz. Testa-se a PRESENÇA do campo e não se ele é verdadeiro.

   A última fica sem `item` de propósito: é a página onde já se está, e o Google
   pede que se omita. */
const migalhasLD = (itens) => {
  itens.forEach((it, i) => {
    if (i < itens.length - 1 && it.href == null) {
      console.warn(umaLinha(`  !! migalha "${it.nome}" sem href e não é a última — o Google recusa`));
    }
  });
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: itens.map((it, i) => ({
      '@type': 'ListItem', position: i + 1, name: it.nome,
      ...(it.href != null ? { item: abs(it.href) } : {}),
    })),
  };
};

/* ============================================================== componentes */
function cartao(v, { prioridade = false } = {}) {
  const f = fotos(v)[0];
  const img = f
    ? `<img src="${esc(f.srcCartao)}" srcset="${esc(f.srcsetCartao)}"
         sizes="(max-width: 620px) 100vw, (max-width: 1000px) 46vw, 30vw"
         alt="${esc(tituloLongo(v))}" width="960" height="720"
         ${prioridade ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
    : '<div style="display:grid;place-items:center;height:100%;color:var(--tinta-3)">Sem foto</div>';

  const selos = [];
  /* Uma etiqueta de estado, nunca duas: os quatro estados excluem-se. «À venda»
     não leva etiqueta nenhuma — é o normal, e uma etiqueta em todos os cartões
     não distingue nada. */
  const est = estadoDe(v);
  if (est !== 'disponivel') {
    selos.push(`<span class="selo selo--${est}">${ESTADOS[est].rotulo}</span>`);
  }
  /* Sem etiqueta «Destaque». O campo continua a existir e é ele que escolhe as
     viaturas do carrossel lá em cima — mas dizer no cartão que a viatura é um
     destaque não informa quem compra de nada, e ficava a competir com as
     etiquetas que informam: reservado, vendido, eléctrico. */
  if (/Elétrico/i.test(v.combustivel)) selos.push(`<span class="selo selo--eletrico">100% elétrico</span>`);
  /* A promoção diz no cartão até quando dura (DL 70/2007): o preço anterior
     vai riscado ao lado do preço, e as datas inteiras na ficha. */
  const promoCartao = promoAtiva(v);
  if (promoCartao) selos.push(`<span class="selo selo--promo" data-promo-fim="${isoDia(promoCartao.fim)}">${esc(promoCartao.nome)} · até ${diaPt(promoCartao.fim).slice(0, 5)}</span>`);

  const spec = (icone, txt) => txt ? `<span class="cartao__spec">${icone}${esc(txt)}</span>` : '';
  const nf = fotos(v).length;

  /* Uma vendida não abre nada: não tem página de detalhe (ver a escrita das
     páginas, lá em baixo) e por isso o cartão não é um link. Fica visível na
     secção «Já vendidas» — o cliente quer o histórico à vista — mas deixa de
     prometer um clique que não leva a lado nenhum.

     O `<a>` era `display: contents`, ou seja não desenhava caixa nenhuma; tirá-lo
     não mexe um pixel no desenho. O que TEM de sair com ele é o resto da
     promessa: o cursor de mão e o hover que levanta o cartão (esse sai no CSS,
     em `.cartao--vendido`). Um cartão que se levanta ao rato e não abre nada é
     pior do que um cartão parado.

     E sai o RODAPÉ inteiro — preço e «Ver →». Chegou a dizer «Vendida» no lugar
     do preço, mas a etiqueta VENDIDO já está por cima da fotografia: era a mesma
     informação duas vezes no mesmo cartão, uma delas debaixo de uma risca de
     separação que não separava nada. Sem rodapé, o cartão acaba na ficha
     técnica, que é o que resta de útil num carro que já saiu. */
  const corpo = `    <div class="cartao__foto">
      ${img}
      ${selos.length ? `<div class="cartao__selos">${selos.join('')}</div>` : ''}
      ${nf > 1 && !estaVendida(v) ? `<span class="cartao__nfotos">${ic.foto}${nf}</span>` : ''}
    </div>
    <div class="cartao__corpo">
      <h3 class="cartao__titulo">${esc(titulo(v))}${v.versao ? `<span class="cartao__versao">${esc(v.versao)}</span>` : ''}</h3>
      <div class="cartao__specs">
        ${spec(ic.cal, v.ano)}
        ${spec(ic.km, v.km != null ? nKm(v.km) : '')}
        ${spec(ic.gota, v.combustivel)}
        ${spec(ic.caixa, v.caixa)}
        ${spec(ic.raio, v.potencia ? v.potencia + ' cv' : '')}
      </div>
      ${estaVendida(v) ? '' : `<div class="cartao__pe">
        <span class="cartao__preco${temPreco(v) ? '' : ' cartao__preco--consulta'}">${esc(precoTexto(v))}${precoAntes(v)}</span>
        <span class="cartao__ver">Ver ${ic.seta}</span>
      </div>`}
    </div>`;

  /* Um `id` só nas vendidas, e serve uma coisa concreta: é para aqui que o
     reencaminhamento do endereço antigo aponta. Sem ele, quem clicasse num link
     antigo de um carro caía no cabeçalho «Já vendidas» e tinha de o procurar
     numa lista que só cresce. Com ele, cai em cima do carro dele.

     O `tabindex="-1"` não põe o cartão na ordem de tabulação (é o que o -1
     faz): serve para o browser poder pôr o FOCO aqui quando a página abre no
     fragmento. Sem isso, quem chega por um link antigo com leitor de ecrã ou
     teclado aterra com o foco no princípio do documento, e a página parece não
     ter ido a lado nenhum. */
  /* A classe leva um dos quatro estados (estadoDe), e não o valor tal e qual:
     aspas num estado escrito à mão saíam do atributo. O resto vai escapado. */
  return `<article class="cartao cartao--${estadoDe(v)}"${estaVendida(v) ? ` id="v-${esc(v.slug)}" tabindex="-1"` : ''}
    data-tipo="${esc(v.tipo)}" data-marca="${esc(v.marca)}" data-combustivel="${esc(v.combustivel)}"
    data-caixa="${esc(v.caixa)}" data-preco="${esc(v.preco ?? '')}" data-ano="${esc(v.ano ?? '')}"
    data-km="${esc(v.km ?? '')}" data-estado="${esc(v.estado)}"
    data-procura="${esc([tituloLongo(v), v.carrocaria, v.combustivel].filter(Boolean).join(' ').toLowerCase())}">
${estaVendida(v) ? corpo : `  <a href="${esc(u('viaturas/' + v.slug + '/'))}" style="display:contents" aria-label="Ver ${esc(tituloLongo(v))}">
${corpo}
  </a>`}
</article>`;
}

const opcoes = (vals, rot) =>
  `<option value="">${rot}</option>` + [...new Set(vals.filter(Boolean))].sort()
    .map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');

/* --------------------------------------------------------------- vitrine --- */
/* A secção dos destaques. O que a manda no desenho não é gosto, é o material:
   das seis viaturas em destaque, QUATRO só têm uma fotografia. Qualquer solução
   que dependa de várias fotos por carro — tiras de miniaturas, trocar a foto ao
   passar o rato — apareceria quebrada na maioria delas.

   Daí a hierarquia: a primeira viatura leva um painel grande, onde uma só foto
   tem espaço para respirar, e as outras ficam numa lista compacta ao lado. Isso
   dá à secção uma leitura editorial em vez de uma fila de cartões todos iguais,
   e resolve o problema de ter pouca matéria-prima por carro.

   O fundo é escuro de propósito: destaca as fotografias, separa esta secção do
   stock completo que vem em branco mais abaixo, e ecoa o hero.

   Aguenta qualquer número de destaques, porque é o cliente que os escolhe no
   backoffice: com um, o painel ocupa tudo; com muitos, a lista rola. */
function vitrine(lista) {
  if (!lista.length) return '';

  /* A ordem dentro do cartão veio da secção «Viaturas em destaque» do SoDrive,
     medida no browser e não copiada de olho: nome e preço na mesma linha de base
     no TOPO, versão abaixo em tom apagado, uma fila de etiquetas de confiança, e
     só depois a fotografia. As especificações ficam por baixo, numa grelha de
     três colunas por duas linhas com o valor em cima e a etiqueta pequena por
     baixo (eles: 06/2023 sobre «Mês/Ano», 36 900 km sobre «Quilómetros»).

     Isto resolve de vez o problema que o cliente apontou — texto sobreposto
     tapava o carro. O cabeçalho ocupa a superfície do cartão, não a foto, e a
     foto fica completamente limpa.

     O que NÃO se trouxe de lá: a pontuação de «Procura elevada» (94/100). É uma
     métrica inventada e não temos dado nenhum que a sustente.

     A grelha leva os SEIS primeiros factos que a viatura tiver, de uma lista
     ordenada por interesse para quem compra. Assim nunca fica um vão vazio numa
     viatura a que falte a potência ou a caixa — e falta numa das catorze.

     A fila de etiquetas sai SEMPRE, mesmo vazia, e o CSS reserva-lhe a altura.
     Sem isso, os cartões sem garantia nem motor eléctrico subiam a fotografia e
     a grelha, e as filas de cada cartão deixavam de bater umas com as outras —
     visto no ecrã, com o Patrol GR e o 3008 desalinhados dos vizinhos. O SoDrive
     não tem este problema porque inventa etiquetas para todos os carros.

     A proporção fica em 4:3 de propósito: as fotos originais são ~4:3 e um corte
     para 16:9 decapita os carros mal enquadrados. */
  const cartao = (v, i) => {
    const f = fotos(v)[0];
    const nf = fotos(v).length;

    const garantia = garantiaDe(v).selo;

    const selos = [];
    const est = estadoDe(v);
    if (est !== 'disponivel') {
      selos.push(`<span class="vit-selo vit-selo--${est}">${ESTADOS[est].rotulo}</span>`);
    }
    if (/el[éeê]ctric|el[éeê]tric/i.test(v.combustivel || '')) selos.push('<span class="vit-selo vit-selo--eletrico">100% elétrico</span>');
    if (garantia) selos.push(`<span class="vit-selo vit-selo--garantia">${esc(garantia)}</span>`);
    if (v.iva_dedutivel) selos.push('<span class="vit-selo vit-selo--iva">IVA dedutível</span>');
    const promo = promoAtiva(v);
    if (promo) selos.push(`<span class="vit-selo vit-selo--promo" data-promo-fim="${isoDia(promo.fim)}">${esc(promo.nome)}</span>`);

    const specs = [
      ['Ano', v.ano],
      ['Quilómetros', v.km != null ? nKm(v.km) : null],
      ['Combustível', v.combustivel],
      ['Transmissão', v.caixa],
      ['Potência', v.potencia ? v.potencia + ' cv' : null],
      ['Carroçaria', v.carrocaria],
      ['Lugares', v.lugares],
      ['Cor', v.cor],
      /* QUATRO e não seis. Com a pista contida na coluna de conteúdo o cartão
         passou a 328 px, e a três colunas sobravam 91 px por célula: «Todo-o-
         terreno» e «Híbrido Plug-in» quebravam em duas linhas, empurravam a
         segunda fila para baixo e desalinhavam os cartões uns dos outros.
         Quatro factos em 2×2 cabem inteiros — e são os que se procuram
         primeiro. Os outros estão todos na página da viatura. */
    ].filter(p => p[1] != null && String(p[1]).trim() !== '').slice(0, 4);

    /* `<div>` a envolver cada par dentro do `<dl>` é HTML válido e é o que
       permite pôr o par todo numa célula da grelha. A etiqueta vem primeiro no
       código — o leitor de ecrã diz «Ano, 2018» — e o CSS inverte só a ordem
       visual, para o valor ficar em cima. */
    const grelha = specs.map(([k, val]) =>
      `<div><dt>${esc(k)}</dt><dd>${esc(String(val))}</dd></div>`).join('');

    return `<li class="vit-item"><article class="vit-cartao">
      <a class="vit-cartao__link" href="${esc(u('viaturas/' + v.slug + '/'))}">
        <div class="vit-cartao__cabeca">
          <h3 class="vit-cartao__linha">
            <span class="vit-cartao__nome">${esc([v.marca, v.modelo].filter(Boolean).join(' '))}</span>
            <span class="vit-cartao__preco">${esc(precoTexto(v))}${precoAntes(v)}</span>
          </h3>
          <p class="vit-cartao__versao">${esc(v.versao || v.carrocaria || '')}</p>
          <p class="vit-cartao__selos">${selos.join('')}</p>
        </div>
        <div class="vit-cartao__foto">
          ${f ? `<img src="${esc(f.src)}" srcset="${esc(f.srcset)}" sizes="(max-width: 700px) 78vw, 400px"
               alt="${esc(tituloLongo(v))}" width="1600" height="1200"
               ${i < 3 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
            : '<div class="vit-cartao__semfoto">Sem fotografia</div>'}
          ${nf > 1 ? `<span class="vit-cartao__nfotos">${ic.foto}${nf}</span>` : ''}
        </div>
        <dl class="vit-cartao__grelha">${grelha}</dl>
      </a>
    </article></li>`;
  };

  /* As setas só aparecem se houver mais de um cartão, e o JS esconde-as se a
     pista couber toda no ecrã. Os pontos são construídos pelo JS a partir dos
     cartões (o SoDrive também os tem, numerados): sem JS a pista arrasta-se
     igual, por isso não faz sentido deixar marcação morta no HTML. */
  const setas = lista.length > 1 ? `<div class="vitrine__setas" id="vitrine-setas">
      <button class="vitrine__seta" type="button" data-passo="-1" aria-label="Viaturas anteriores">${ic.esq}</button>
      <button class="vitrine__seta" type="button" data-passo="1" aria-label="Viaturas seguintes">${ic.dir}</button>
    </div>` : '';

  return `<section class="vitrine" aria-labelledby="vitrine-t">
  <div class="envolve vitrine__topo">
    <div>
      <p class="sobretitulo">A nossa seleção</p>
      <h2 class="h-secao" id="vitrine-t">Viaturas em destaque</h2>
    </div>
    ${setas}
  </div>
  <!-- Sem tabindex na pista. Tinha-o para se poder percorrer com as setas do
       teclado, mas um contentor focável de bordo a bordo desenha o anel de foco
       de um lado ao outro do ecrã, e lia-se como uma moldura azul à volta da
       secção. O Chrome acende-o mesmo depois de um clique de rato, logo que se
       toque numa tecla — foi assim que apareceu. Não se perde acesso: cada
       cartão é um link, o Tab arrasta a pista atrás do foco, e as setas e os
       pontos fazem o resto. -->
  <ol class="vitrine__pista" id="vitrine-pista"
      aria-label="Viaturas em destaque — arraste para o lado para ver mais">
    ${lista.map(cartao).join('')}
  </ol>
  <div class="envolve"><div class="vitrine__pontos" id="vitrine-pontos" hidden></div></div>
</section>`;
}

/* =================================================================== páginas */
function paginaInicial() {
  const destaque = aVenda.filter((v) => v.destaque);
  const lista = destaque.length ? destaque : aVenda.slice(0, 8);
  const marcas = aVenda.map((v) => v.marca);

  /* A grelha do stock deixa de fora o que o carrossel já mostrou logo acima.
     Antes repetia-se: das oito primeiras por ordem, quatro eram destaques e
     apareciam duas vezes no mesmo ecrã. Compara-se com a lista REAL do
     carrossel e não com o campo `destaque`, porque quando não há nenhum
     destaque marcado o carrossel mostra as oito primeiras — e aí a comparação
     pelo campo não excluía nada e a repetição voltava inteira.

     Se o cliente marcar quase tudo como destaque, sobra pouco para esta grelha;
     abaixo de quatro viaturas volta a mostrar o stock todo, que é melhor do que
     uma secção com dois carros perdidos. */
  const naVitrine = new Set(lista.map((v) => v.slug));
  const restantes = aVenda.filter((v) => !naVitrine.has(v.slug));
  /* Seis e não oito: a grelha da página tem 1160 px úteis e colunas de 288 no
     mínimo, o que dá TRÊS colunas — medido, não suposto. Com oito, a última fila
     ficava com dois cartões e um vão à direita. Seis fecha as filas certinhas a
     três, a duas e a uma coluna, que são as três larguras que a grelha assume. */
  const baseStock = restantes.length >= 4 ? restantes : aVenda;
  const stock = baseStock.slice(0, 6);
  /* O botão aparece sempre que a grelha não estiver a mostrar o stock todo —
     seja por causa do limite, seja por causa das que foram para o carrossel. */
  const haMaisStock = stock.length < aVenda.length;

  /* Uma marca por cartão, com a contagem — dá para escolher pela marca sem
     abrir os filtros, que é como muita gente começa a procurar carro. */
  /* Num Map, e só as marcas escritas: num objecto, «__proto__» desaparecia
     da faixa e «toString» contava a partir de uma função (a ordem partia). */
  const contaMarcas = new Map();
  aVenda.forEach((v) => { if (temTexto(v.marca)) contaMarcas.set(v.marca, (contaMarcas.get(v.marca) || 0) + 1); });
  const marcasOrdenadas = [...contaMarcas.keys()].sort((a, b) =>
    contaMarcas.get(b) - contaMarcas.get(a) || a.localeCompare(b, 'pt'));

  /* NATAL NA PÁGINA INICIAL (o Luís, 9 nov 2026: «alguma coisa muito simples
     alusiva ao Natal», «uma neve ou assim»). Só enquanto houver uma promoção
     de Natal em vigor: uma neve leve no topo e uma faixa com a promoção, no
     fim do texto do hero (o Renato: «fica melhor no final»). As
     duas levam o fim em data-promo-fim, e o site.js tira-as no dia a seguir,
     mesmo sem o site ser publicado outra vez. A neve fica por trás do texto,
     não apanha toques e pára com o movimento reduzido (no CSS). */
  const natal = aVenda.map(promoAtiva).filter((p) => p && /natal/i.test(p.nome));
  const fimNatal = natal.length ? new Date(Math.max(...natal.map((p) => p.fim.getTime()))) : null;
  const diaLongo = (d) => new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
  const neve = fimNatal ? `<div class="hero__neve" aria-hidden="true" data-promo-fim="${isoDia(fimNatal)}">${'<i></i>'.repeat(14)}</div>` : '';
  const faixaNatal = fimNatal ? `<p class="faixa-natal" data-promo-fim="${isoDia(fimNatal)}"><span><svg class="faixa-natal__estrela" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2l2.4 6.9H22l-6 4.6 2.3 7.1L12 16.3l-6.3 4.3L8 13.5 2 8.9h7.6z"/></svg>${esc(natal[0].nome)} em viaturas selecionadas, até ${diaLongo(fimNatal)}</span><a href="${u('viaturas/')}">Ver viaturas</a></p>` : '';

  const corpo = `
<section class="hero hero--curto">
  <div class="hero__fundo">
    <img src="${u('assets/img/hero-2000.webp')}" srcset="${u('assets/img/hero-1200.webp')} 1200w, ${u('assets/img/hero-2000.webp')} 2000w"
         sizes="100vw" alt="" width="2000" height="1000" fetchpriority="high" decoding="async">
  </div>
  ${neve}
  <div class="hero__corpo">
    <!-- A linha de cima leva o NOME e o sítio. É a única forma de o nome da
         marca aparecer como texto visível na página inicial: o logótipo é um
         SVG e o h1 passou a ser uma frase sem marca. Para quem procura «lr
         motors», isto ajuda; para quem chega, diz logo onde é o stand.

         Sai das definições e não escrito à mão, para não divergir se o nome ou
         a localidade mudarem. O campo reclamo fica como estava: alimenta também
         o texto do rodapé, e lá faz sentido a frase e não o nome.

         (Sem crases neste comentário. Ele vive dentro de um template literal, e
         uma crase aqui abre um literal aninhado — já parti o gerador três vezes
         com isto.) -->
    <p class="sobretitulo sobretitulo--claro">${[def.empresa.nome_comercial, def.stand.localidade].filter(temTexto).map(esc).join(' · ')}</p>
    <h1 class="hero__titulo">${esc(def.textos.hero_titulo)}</h1>
    <p class="hero__texto">${esc(def.textos.hero_texto)}</p>
    ${faixaNatal}
  </div>
</section>

<!-- No telemóvel os quatro campos empilhados ocupavam meio ecrã antes de se ver
     um único carro, por isso dobra-se.

     Começou por ser um <details> e teve de deixar de ser. Com o <details>, o
     estado «fechado» vive no elemento, e acima dos 620 px o resumo tem
     display none — quem fechasse no telemóvel e alargasse a janela ficava com
     um painel vazio de 34 px e nada em que carregar. Tentei remendar com o
     evento resize, com ResizeObserver e com matchMedia, e a lição foi outra: se a
     correcção depende de um evento disparar, há sempre um caso em que não
     dispara.

     Agora quem manda é o CSS. A regra que esconde os campos só existe dentro da
     media query do telemóvel, portanto acima dos 620 px os campos estão SEMPRE
     visíveis, não interessa em que estado o JavaScript os deixou — o caso
     partido deixou de ser possível de exprimir. E o estado por omissão é
     ABERTO: sem JavaScript o painel fica como sempre esteve. -->
<div class="procura-rapida">
  <form action="${u('viaturas/')}" method="get">
    <div class="procura-rapida__caixa" id="procura-rapida">
      <button class="procura-rapida__resumo" type="button" id="procura-alternar"
              aria-expanded="true" aria-controls="procura-campos">
        <span class="procura-rapida__rotulo">${ic.filtro} Procurar viatura</span>
        ${ic.dir}
      </button>
      <div class="procura-rapida__campos" id="procura-campos">
        <div class="campo"><label class="campo__rot" for="q-tipo">Tipo</label>
          <select id="q-tipo" name="tipo">${opcoes(aVenda.map((v) => v.tipo), 'Todos')}</select></div>
        <div class="campo"><label class="campo__rot" for="q-marca">Marca</label>
          <select id="q-marca" name="marca">${opcoes(marcas, 'Todas')}</select></div>
        <div class="campo"><label class="campo__rot" for="q-comb">Combustível</label>
          <select id="q-comb" name="combustivel">${opcoes(aVenda.map((v) => v.combustivel), 'Todos')}</select></div>
        <div class="campo"><label class="campo__rot" for="q-max">Preço até</label>
          <select id="q-max" name="precoMax">
            <option value="">Sem limite</option>
            ${[10000, 15000, 20000, 25000, 30000, 40000, 60000].map((pr) => `<option value="${pr}">${nEuro(pr)}</option>`).join('')}
          </select></div>
        <div class="campo"><span class="campo__rot" aria-hidden="true">&nbsp;</span>
          <button class="btn btn--principal" type="submit">Procurar</button></div>
      </div>
    </div>
  </form>
</div>

${vitrine(lista)}

<section class="secao secao--tenue">
  <div class="envolve">
    <p class="sobretitulo">As nossas marcas</p>
    <h2 class="h-secao" style="margin-bottom:1.4rem">Escolha pela marca</h2>
  </div>
  ${fitaMarcas(marcasOrdenadas)}
</section>

<section class="secao" id="stock">
  <div class="envolve">
    <div class="secao__topo">
      <div>
        <p class="sobretitulo">Em stock</p>
        <h2 class="h-secao">As viaturas que temos agora</h2>
      </div>
      <a class="btn btn--contorno" href="${u('viaturas/')}">Procurar com filtros ${ic.seta}</a>
    </div>
    <div class="grelha">${stock.map((v) => cartao(v)).join('')}</div>
    <!-- Havia aqui um segundo botão que ia para a mesma página que o de cima e
         dizia praticamente o mesmo. Ficou um só, e agora tem uma função
         diferente da do canto: aquele é filtrar, este é ver o resto. -->
    ${haMaisStock ? `<div class="secao__mais">
      <a class="btn btn--principal" href="${u('viaturas/')}">Ver mais viaturas ${ic.seta}</a>
    </div>` : ''}
  </div>
</section>

<section class="secao secao--escura">
  <div class="envolve">
    <p class="sobretitulo sobretitulo--claro">Porquê a LR Motors</p>
    <h2 class="h-secao h-secao--claro" style="margin-bottom:2rem">${esc(def.textos.sobre_titulo)}</h2>
    <div class="cartas">
      <div class="carta carta--escura"><div class="carta__icone">${ic.escudo}</div>
        <h3>Garantia incluída</h3><p>Em todas as viaturas, com o prazo escrito no contrato.</p></div>
      <div class="carta carta--escura"><div class="carta__icone">${ic.ferramenta}</div>
        <h3>Oficina própria</h3><p>Mecânica em casa. Sai revista e pronta a andar.</p></div>
      <div class="carta carta--escura"><div class="carta__icone">${ic.troca}</div>
        <h3>Retoma</h3><p>Avaliamos o seu carro e abatemos no preço.</p></div>
      <div class="carta carta--escura"><div class="carta__icone">${ic.cartao}</div>
        <h3>Financiamento</h3><p>Simulação sem compromisso, resposta no próprio dia.</p></div>
    </div>
  </div>
</section>

<!-- Um painel só, com o mapa encostado ao bordo em vez de duas caixas lado a
     lado com um vale no meio. O texto encolheu ao osso: quem chega aqui quer a
     morada, o horário de hoje e um caminho — não um parágrafo. -->
<section class="secao secao--tenue" id="visitar">
  <div class="envolve">
    <div class="visita">
      <div class="visita__info">
        <p class="sobretitulo">Venha ver ao vivo</p>
        <h2 class="h-secao">Estamos em ${esc(def.stand.localidade)}</h2>
        <p class="visita__lead">Passe pelo stand sem marcação.</p>
        <ul class="visita__factos">
          <li>${ic.pin}<span><b>${esc(def.stand.morada)}</b><br>${localidadeDoStand()}</span></li>
          <li>${ic.tel}<span><b><a href="${esc(TELEFONE_1.href)}">${esc(TELEFONE_1.texto)}</a></b>
            <small>(${esc(TELEFONE_1.nota)})</small></span></li>
        </ul>
        <!-- O dia de hoje é marcado pelo JS, não pelo gerador: o site é
             estático e o HTML de segunda-feira ficaria a dizer «hoje» no
             sábado. Sem JS, a lista aparece inteira e certa na mesma. -->
        <ul class="horario horario--visita" id="horario-inicio">
          ${HORARIO.map((h) => `<li data-dias="${esc(h.dias)}"><span>${esc(h.dias)}</span><span>${esc(h.horas)}</span></li>`).join('')}
        </ul>
        ${notaVisita()}
        <div class="visita__acoes">
          <!-- Os mesmos dois botões da página de Contactos, pela mesma ordem. -->
          <a class="btn btn--principal" href="${esc(TELEFONE_1.href)}">${ic.tel} Ligar agora</a>
          <a class="btn btn--contorno" href="${esc(COMO_CHEGAR)}"
             target="_blank" rel="noopener">${ic.pin} Como chegar</a>
        </div>
        <!-- A nota do custo da chamada junto do botão que liga, como nos
             Contactos (DL 59/2021, art. 3.º). -->
        <p class="nota-chamada">(${esc(TELEFONE_1.nota)})</p>
      </div>
      <div class="visita__mapa">${mapa()}</div>
    </div>
  </div>
</section>`;

  return pagina({
    pag: '',
    titulo: 'LR Motors — Carros usados em Vila Verde, Braga | Carros, motos e off-road',
    descricao: `Stand de automóveis em Vila Verde, Braga. ${aVenda.length} viaturas usadas com garantia, retoma e financiamento. Oficina de mecânica própria.`,
    corpo,
    jsonld: [standLD, {
      '@context': 'https://schema.org', '@type': 'WebSite',
      name: def.empresa.nome_comercial, alternateName: 'LRMotors', url: abs(''),
      inLanguage: 'pt-PT', publisher: { '@id': abs('#stand') },
    }, {
      '@context': 'https://schema.org', '@type': 'ItemList',
      name: 'Viaturas em stock na LR Motors', numberOfItems: aVenda.length,
      itemListElement: aVenda.map((v, i) => ({
        '@type': 'ListItem', position: i + 1,
        url: abs('viaturas/' + v.slug + '/'), name: tituloLongo(v),
      })),
    }],
  });
}

/* O mapa é o mesmo componente na inicial e nos contactos. Só carrega depois de
   consentimento: o embed do Google instala cookies antes de qualquer
   interacção, e o consentimento tem de ser prévio (art. 5.º da Lei 41/2004). */
function mapa() {
  const q = encodeURIComponent(MORADA_NUMA_LINHA);
  return `<div class="mapa" id="mapa" data-mapa="https://www.google.com/maps?q=${q}&output=embed">
    <!-- O texto diz que isto é o mapa E porque é que aparece: o mapa é de
         terceiros, portanto quem recusou no aviso tem de o ver por carregar —
         o que faltava era dizê-lo aqui. (Falava num botão «Apenas necessários»
         que o aviso nunca teve; os botões são «Recusar» e «Aceitar».) -->
    <div class="mapa__consentimento" id="mapa-consentimento">
      ${ic.pin}
      <p><b>Mapa do Google</b><br>
         Fica por carregar até o autorizar, porque vem dos servidores do Google e pode
         instalar cookies. Se escolheu «Recusar» no aviso, é por isso.</p>
      <div style="display:flex;gap:.5rem;flex-wrap:wrap;justify-content:center">
        <button class="btn btn--principal" type="button" id="btn-mapa">Carregar o mapa</button>
        <a class="btn btn--contorno" href="${esc(LINK_DO_MAPA)}" target="_blank" rel="noopener">Abrir no Google Maps</a>
      </div>
    </div>
    <!-- Retirar a autorização tem de ser tão fácil como dá-la (RGPD, art. 7.º,
         n.º 3): este botão só aparece com o mapa carregado, tira o iframe na
         hora e guarda «não» — o mesmo que «Recusar» no aviso. -->
    <button class="mapa__retirar" type="button" id="btn-mapa-retirar" hidden>Deixar de carregar o mapa</button>
  </div>`;
}

function paginaViaturas() {
  const marcas = aVenda.map((v) => v.marca);
  const corpo = `
<section class="secao" style="padding-top:2rem">
  <div class="envolve">
    <nav class="migalhas" aria-label="Migalhas">
      <a href="${u('')}">Início</a> <span>›</span> <span aria-current="page">Viaturas</span>
    </nav>
    <div class="secao__topo">
      <div>
        <p class="sobretitulo">Stock atual</p>
        <h1 class="h-secao">Viaturas disponíveis</h1>
      </div>
    </div>

    <div class="filtros-movel">
      <button class="btn btn--contorno" type="button" id="btn-filtros" style="width:100%">${ic.filtro} Filtrar viaturas</button>
    </div>

    <form class="filtros" id="filtros">
      <div class="filtros__grelha">
        <div class="campo"><label class="campo__rot" for="f-q">Pesquisar</label>
          <input id="f-q" name="q" type="search" placeholder="Marca, modelo…" autocomplete="off"></div>
        <div class="campo"><label class="campo__rot" for="f-tipo">Tipo</label>
          <select id="f-tipo" name="tipo">${opcoes(aVenda.map((v) => v.tipo), 'Todos')}</select></div>
        <div class="campo"><label class="campo__rot" for="f-marca">Marca</label>
          <select id="f-marca" name="marca">${opcoes(marcas, 'Todas')}</select></div>
        <div class="campo"><label class="campo__rot" for="f-comb">Combustível</label>
          <select id="f-comb" name="combustivel">${opcoes(aVenda.map((v) => v.combustivel), 'Todos')}</select></div>
        <div class="campo"><label class="campo__rot" for="f-caixa">Caixa</label>
          <select id="f-caixa" name="caixa">${opcoes(aVenda.map((v) => v.caixa), 'Todas')}</select></div>
        <div class="campo"><label class="campo__rot" for="f-max">Preço até</label>
          <select id="f-max" name="precoMax"><option value="">Sem limite</option>
            ${[10000, 15000, 20000, 25000, 30000].map((p) => `<option value="${p}">${nEuro(p)}</option>`).join('')}</select></div>
        <div class="campo"><label class="campo__rot" for="f-ano">A partir de</label>
          <select id="f-ano" name="anoMin"><option value="">Qualquer ano</option>
            ${[2015, 2018, 2020, 2022, 2024].map((a) => `<option value="${a}">${a}</option>`).join('')}</select></div>
        <div class="campo"><label class="campo__rot" for="f-ordem">Ordenar</label>
          <select id="f-ordem" name="ordem">
            <option value="recentes">Mais recentes</option>
            <option value="preco-asc">Preço: menor primeiro</option>
            <option value="preco-desc">Preço: maior primeiro</option>
            <option value="km-asc">Menos quilómetros</option>
          </select></div>
      </div>
      <div class="filtros__pe">
        <p class="filtros__contagem" id="contagem" role="status"><b>${aVenda.length}</b> viaturas</p>
        <button class="limpar" type="button" id="btn-limpar">Limpar filtros</button>
      </div>
      <div class="filtros__fechar" style="display:none">
        <button class="btn btn--principal" type="button" id="btn-ver" style="width:100%">Ver resultados</button>
      </div>
    </form>

    <div class="grelha" id="grelha">${aVenda.map((v, i) => cartao(v, { prioridade: i < 3 })).join('')}</div>
    <div class="vazio" id="vazio" hidden>
      <h3>Nenhuma viatura com estes filtros</h3>
      <p>Experimente alargar a pesquisa — ou diga-nos o que procura e nós encontramos.</p>
      <a class="btn btn--principal" href="${esc(waMe())}" rel="noopener">${ic.zap} Dizer o que procuro</a>
    </div>

    ${vendidas.length && def.opcoes.mostrar_vendidos ? `
    <div class="secao__topo" id="vendidas" style="margin-top:3rem">
      <div><p class="sobretitulo">Histórico</p><h2 class="h-secao">Já vendidas</h2></div>
    </div>
    <div class="grelha">${vendidas.map((v) => cartao(v)).join('')}</div>` : ''}
  </div>
</section>`;

  return pagina({
    pag: 'viaturas/',
    titulo: `Viaturas usadas em Vila Verde, Braga — ${aVenda.length} em stock | LR Motors`,
    descricao: `Todas as viaturas disponíveis na LR Motors, em Vila Verde. Carros, motos e off-road com garantia, retoma e financiamento. Filtre por marca, preço, combustível e ano.`,
    corpo,
    jsonld: [
      migalhasLD([{ nome: 'Início', href: '' }, { nome: 'Viaturas' }]),
      {
        '@context': 'https://schema.org', '@type': 'ItemList',
        name: 'Viaturas em stock na LR Motors',
        numberOfItems: aVenda.length,
        itemListElement: aVenda.map((v, i) => ({
          '@type': 'ListItem', position: i + 1,
          url: abs('viaturas/' + v.slug + '/'), name: tituloLongo(v),
        })),
      },
    ],
  });
}

function paginaViatura(v) {
  /* Só as que estão à venda chegam aqui — as vendidas ficaram sem ficha e o seu
     endereço passou a ser um reencaminhamento. Isto não é uma verificação de
     segurança, é o contrato escrito: se alguém voltar a passar-lhe uma vendida,
     a construção pára aqui em vez de publicar uma ficha com preço de um carro
     que já saiu. */
  if (estaVendida(v)) {
    throw new Error(`paginaViatura() recebeu uma viatura vendida (${v.slug}). As vendidas não têm ficha — veja os stubs em main().`);
  }
  const fs_ = fotos(v);
  const nome = tituloLongo(v);
  const disp = `https://schema.org/${ESTADOS[estadoDe(v)].schema}`;

  /* Mês e ano na mesma linha, como se lê num livrete: 03 / 2025.
     ---------------------------------------------------------------------------
     Esta linha já foi de três maneiras, e esta é a que o cliente escolheu. O mês
     esteve numa linha «Data da matrícula» à parte, e esteve por baixo do ano em
     letra pequena — que obrigava a célula do ano a ter duas linhas e, com a
     grelha de duas colunas, arrastava a dos quilómetros com ela.

     Duas peças, e não um texto só: o mês vai mais pequeno e sem o negrito do
     ano, que é o que se procura nesta linha. E são duas peças escapadas pelo
     gerador, não marcação vinda dos dados — o backoffice não tem por aqui
     maneira de meter HTML numa ficha técnica.

     Os espaços à volta da barra são NÃO SEPARÁVEIS (U+00A0): a célula é estreita
     e alinhada à direita, e com espaços normais «03 /» podia ficar numa linha e
     «2025» na seguinte. Uma data partida em duas lê-se como duas coisas.

     O mês é guardado por NOME no backoffice, escolhido de uma lista, porque é
     assim que o cliente o reconhece; a conversão para número é aqui. Com zero à
     frente, senão «3 / 2025» ao lado de «03 / 2025» ficava desalinhado. */
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const nMes = MESES.indexOf(String(v.mes || '').trim()) + 1;
  const matricula = v.ano
    ? (nMes
        ? { antes: `${String(nMes).padStart(2, '0')}\u00A0/\u00A0`, valor: String(v.ano) }
        : String(v.ano))
    : null;

  const specs = [
    /* «Ano», por decisão do cliente. Eu tinha posto «1.ª matrícula» quando o
       mês entrou na célula, por achar que «Ano: 03/2024» dizia uma coisa e
       mostrava outra; ele preferiu «Ano», e o mês vai mais pequeno e sem
       negrito precisamente para o ano continuar a ser o que se lê. Fica escrito
       para ninguém «corrigir» isto outra vez. */
    ['Ano', matricula], ['Quilómetros', v.km != null ? nKm(v.km) : null],
    ['Combustível', v.combustivel], ['Caixa', v.caixa],
    ['Potência', v.potencia ? v.potencia + ' cv' : null],
    ['Carroçaria', v.carrocaria], ['Cor', v.cor],
    ['Lugares', v.lugares], ['Portas', v.portas], ['Origem', v.origem],
    /* Informação que o DL 74/93 obriga a prestar na venda de veículos usados.
       Só aparece quando o stand a preencher — não se inventa. */
    ['Matrícula', v.matricula],
    ['Ano de construção', v.ano_construcao],
    ['Proprietários anteriores', v.registos_anteriores],
    ['Cilindrada', v.cilindrada ? v.cilindrada + ' cm³' : null],
    /* A garantia (garantiaDe): a da marca, ou só o prazo da legal. */
    ['Garantia', garantiaDe(v).linha || null],
  ].filter(([, val]) => val !== null && val !== undefined && val !== '');

  const galeria = fs_.length ? `
<div class="galeria">
  <div class="galeria__principal">
    <img id="foto-principal" src="${esc(fs_[0].src)}" srcset="${esc(fs_[0].srcset)}"
         sizes="(max-width: 980px) 100vw, 62vw" alt="${esc(nome)}"
         width="1600" height="1200" fetchpriority="high" decoding="async">
    ${fs_.length > 1 ? `
    <button class="galeria__nav galeria__nav--ant" type="button" data-passo="-1" aria-label="Foto anterior">${ic.esq}</button>
    <button class="galeria__nav galeria__nav--seg" type="button" data-passo="1" aria-label="Foto seguinte">${ic.dir}</button>
    <span class="galeria__contador"><span id="foto-n">1</span>/${fs_.length}</span>` : ''}
  </div>
  ${fs_.length > 1 ? `<div class="galeria__tiras" role="tablist" aria-label="Fotografias">
    ${fs_.map((f, i) => `<button class="tira" type="button" role="tab" data-i="${i}" aria-current="${i === 0}"
      aria-label="Fotografia ${i + 1}"><img src="${esc(f.srcCartao)}" alt="" width="96" height="72" loading="lazy" decoding="async"></button>`).join('')}
  </div>` : ''}
</div>
<dialog class="lightbox" id="lightbox">
  <div class="lightbox__corpo">
    <img id="lb-img" src="" alt="">
    <button class="lightbox__x" type="button" id="lb-x" aria-label="Fechar">${ic.x}</button>
    ${fs_.length > 1 ? `<button class="lightbox__nav lightbox__nav--ant" type="button" data-passo="-1" aria-label="Anterior">${ic.esq}</button>
    <button class="lightbox__nav lightbox__nav--seg" type="button" data-passo="1" aria-label="Seguinte">${ic.dir}</button>
    <span class="lightbox__contador"><span id="lb-n">1</span> de ${fs_.length}</span>` : ''}
  </div>
</dialog>
<script type="application/json" id="fotos-json">${jsonNoScript(fs_.map((f) => ({ src: f.src, srcset: f.srcset })))}</script>`
    : '<div class="galeria__principal" style="display:grid;place-items:center;color:var(--tinta-3)">Sem fotografias</div>';

  /* Linhas vazias e espaços em volta fora: o campo é uma lista escrita à mão
     no backoffice, e um Enter a mais deixava um marcador sozinho na página. */
  const equipamento = (Array.isArray(v.equipamento) ? v.equipamento : [])
    .map((x) => String(x ?? '').trim()).filter(Boolean);

  /* Não há aviso de «vendido» porque não há página de vendido: desde que as
     vendidas deixaram de ter ficha, esta função só corre para as que estão à
     venda. Quem chega a um endereço antigo de uma vendida é reencaminhado
     (ver os stubs, no fim do ficheiro) e o texto do aviso vive lá. */
  const AVISOS = {
    reservado: 'Viatura reservada. Fale connosco para saber se volta a ficar disponível.',
    brevemente: 'Esta viatura chega em breve. Fale connosco para a reservar antes de entrar no stand.',
  };
  const aviso = AVISOS[estadoDe(v)]
    ? `<p class="painel__aviso painel__aviso--${estadoDe(v)}">${AVISOS[estadoDe(v)]}</p>` : '';

  /* Etiquetas do cabeçalho — as mesmas do carrossel da inicial, para a viatura
     se ler igual onde quer que apareça. */
  const garantiaTxt = garantiaDe(v).selo;
  const selosFicha = [];
  if (estadoDe(v) !== 'disponivel') {
    selosFicha.push(`<span class="vit-selo vit-selo--${estadoDe(v)}">${ESTADOS[estadoDe(v)].rotulo}</span>`);
  }
  if (/el[\u00e9e\u00ea]ctric|el[\u00e9e\u00ea]tric/i.test(v.combustivel || '')) selosFicha.push('<span class="vit-selo vit-selo--eletrico">100% elétrico</span>');
  if (garantiaTxt) selosFicha.push(`<span class="vit-selo vit-selo--garantia">${esc(garantiaTxt)}</span>`);
  /* IVA DEDUTÍVEL é um campo próprio desde que se percebeu que o cliente o
     andava a escrever à mão no campo da GARANTIA — «18 meses - Iva dedutível»,
     em duas viaturas. É a segunda vez que ele usa um campo de texto como
     depósito do que falta (a primeira foi o «BREVEMENTE», no mesmo sítio), e
     das duas vezes o que estava escrito era um pedido de funcionalidade.
     Interessa a quem compra em nome de uma empresa, e é dos primeiros filtros
     de quem o faz — por isso é etiqueta, e não uma linha perdida no texto. */
  if (v.iva_dedutivel) selosFicha.push('<span class="vit-selo vit-selo--iva">IVA dedutível</span>');

  const corpo = `
<section class="ficha">
  <div class="envolve">
    <nav class="migalhas" aria-label="Migalhas">
      <a href="${u('')}">Início</a> <span>›</span>
      <a href="${u('viaturas/')}">Viaturas</a> <span>›</span>
      <span aria-current="page">${esc(nome)}</span>
    </nav>

    <!-- O título saiu do painel lateral para aqui, a toda a largura. Estava
         dentro da caixa do preço, o que dava à página um h1 encaixado numa
         barra lateral de 391 px enquanto a fotografia mandava no ecrã. -->
    <header class="ficha__topo">
      <h1 class="ficha__titulo">${esc([v.marca, v.modelo].filter(Boolean).join(' '))}</h1>
      ${v.versao ? `<p class="ficha__versao">${esc(v.versao)}</p>` : ''}
      ${selosFicha.length ? `<p class="ficha__selos">${selosFicha.join('')}</p>` : ''}
    </header>

    <div class="ficha__disposicao">
      <div class="ficha__galeria">${galeria}</div>

      <aside class="ficha__lado">
        <div class="painel">
          <p class="painel__preco${temPreco(v) ? '' : ' painel__preco--consulta'}">${esc(precoTexto(v))}</p>
          ${(() => { const p = promoAtiva(v); return p ? `<p class="painel__promo" data-promo-fim="${isoDia(p.fim)}"><strong>${esc(p.nome)}</strong>, de ${diaPt(p.inicio)} a ${diaPt(p.fim)}. Antes: <s>${esc(nEuro(p.antes))}</s>.</p>` : ''; })()}
          <p class="painel__iva">${temPreco(v)
            ? (eBrevemente(v)
                ? 'Preço final, com todos os impostos incluídos. Ainda não chegou ao stand.'
                : 'Preço final, com todos os impostos incluídos.')
            : 'Contacte-nos para saber o preço e as condições desta viatura.'}${v.iva_dedutivel ? ' IVA dedutível para empresas.' : ''}</p>
          ${aviso}
          ${notaVisita('nota-visita--painel')}
          <div class="painel__acoes">
            <a class="btn btn--principal" href="${esc(TELEFONE_1.href)}">${ic.tel} ${esc(TELEFONE_1.texto)}</a>
            <p class="nota-chamada">(${esc(TELEFONE_1.nota)})</p>
            <a class="btn btn--zap" href="${esc(waMe('Olá! Tenho interesse no ' + nome + ' — ' + abs('viaturas/' + v.slug + '/')))}" rel="noopener">${ic.zap} Perguntar no WhatsApp</a>
            <a class="btn btn--contorno" href="${u('contactos/')}">${ic.pin} Como chegar ao stand</a>
          </div>
          <!-- Sem «Ref.»: o que lá estava era o slug do endereço, um
               identificador técnico que eu tinha posto a fazer de referência.
               Não é referência nenhuma do stand e não dizia nada a ninguém. -->
        </div>
      </aside>
      <div class="ficha__corpo">
        <!-- A ficha técnica estava espremida na barra lateral, em quinze
             cartõezinhos com contorno de 150 px. Passou para a coluna larga e
             para a forma de uma folha de especificações: rótulo à esquerda,
             valor à direita, uma risca a separar. Lê-se de cima a baixo e
             deixou de competir com o painel do preço. -->
        <div class="bloco">
          <h2>Ficha técnica</h2>
          <dl class="specs">
            <!-- Um valor pode vir em DUAS peças, quando parte dele tem menos
                 peso do que o resto — é o caso do mês, que acompanha o ano mas
                 não é o que se procura na linha.

                 O que NÃO se faz é voltar a deixar passar marcação em cru para
                 aqui. Havia essa saída e foi tirada de propósito: quem escolhe
                 é a estrutura (duas peças ou uma), e quem escapa continua a ser
                 este sítio, sempre. Assim o backoffice não tem por onde meter
                 marcação numa ficha técnica.

                 Sem nomes de etiquetas por extenso neste comentário: ele vai no
                 HTML publicado, e uma procura por etiquetas mortas na ficha
                 dava-o como resultado. Perdi um diagnóstico com isso. -->
            ${specs.map(([r, val]) => {
              const dd = val && typeof val === 'object'
                ? `<span class="spec__antes">${esc(val.antes)}</span>${esc(val.valor)}`
                : esc(val);
              return `<div class="spec"><dt>${esc(r)}</dt><dd>${dd}</dd></div>`;
            }).join('')}
          </dl>
        </div>

        <!-- Equipamento. A ordem é a que o cliente pediu: primeiro o que o
             carro é (ficha técnica), depois o que traz, e só no fim o que o
             stand tem a dizer sobre ele.

             Esteve tempo demais fora do site: o campo existia no backoffice e
             as onze viaturas tinham dez extras cada uma, vindos do
             Standvirtual, que nunca chegaram a aparecer a ninguém. -->
        ${equipamento.length ? `<div class="bloco">
          <h2>Equipamento</h2>
          <ul class="equipa">
            ${equipamento.map((x) => `<li>${ic.check}<span>${esc(x)}</span></li>`).join('')}
          </ul>
        </div>` : ''}

        ${textoRico(v.descricao) ? `<div class="bloco">
          <h2>Descrição</h2>
          ${textoRico(v.descricao)}
        </div>` : ''}
      </div>

    </div>
  </div>
</section>

<div class="barra-contacto">
  <a class="btn btn--principal" href="${esc(TELEFONE_1.href)}">${ic.tel} Ligar</a>
  <a class="btn btn--zap" href="${esc(waMe())}" rel="noopener">${ic.zap} WhatsApp</a>
  <!-- O botão «Ligar» não mostra o número, e a nota do custo da chamada tem de
       estar junto de cada botão que liga (DL 59/2021, art. 3.º): o número com a
       nota, pela biblioteca legal-comum, numa linha por baixo dos dois botões. -->
  ${legal('telefone', telefoneHtml(TELEFONE_1.numero, { comIndicativo: false, frase: 'com-a', classe: 'barra-contacto__numero', classeNota: 'nota-chamada' }))}
</div>`;

  /* Product + Offer: é o tipo que ainda produz resultado enriquecido no Google.
     O `Vehicle`/`Car` foi descontinuado em Setembro de 2025 e deixou de aparecer.
     Nada aqui é marcado sem estar visível na página — é regra explícita do Google. */
  const produtoLD = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: nome,
    description: v.descricao,
    image: fs_.slice(0, 6).map((f) => abs(f.src.replace(BASE + '/', ''))),
    brand: { '@type': 'Brand', name: v.marca },
    ...(v.cor ? { color: v.cor } : {}),
    ...(nKm(v.km) ? { mileageFromOdometer: { '@type': 'QuantitativeValue', value: v.km, unitCode: 'KMT' } } : {}),
    ...(v.caixa ? { vehicleTransmission: v.caixa } : {}),
    ...(v.combustivel ? { fuelType: v.combustivel } : {}),
    /* O ano de produção é o «Ano de construção» quando o dono o põe (o DL 74/93
       pede-o quando difere do da matrícula, e a ficha mostra-o); sem ele, é o
       da primeira matrícula. Antes ia sempre o da matrícula, e o Google ficava a
       dizer outra coisa que a ficha. */
    ...(Number.isInteger(v.ano_construcao) || v.ano ? { productionDate: String(Number.isInteger(v.ano_construcao) ? v.ano_construcao : v.ano) } : {}),
    /* Sem preço publicado, o Offer vai sem `price`: marcar um preço que não
       está visível na página é expressamente proibido pelo Google. */
    offers: {
      '@type': 'Offer',
      ...(temPreco(v) ? { price: v.preco, priceCurrency: 'EUR' } : {}),
      availability: disp,
      itemCondition: 'https://schema.org/UsedCondition',
      url: abs('viaturas/' + v.slug + '/'),
      seller: { '@id': abs('#stand') },
    },
  };

  return pagina({
    pag: 'viaturas/' + v.slug + '/',
    titulo: `${nome}${v.ano ? ' de ' + v.ano : ''} — ${precoTexto(v)} | LR Motors Vila Verde`,
    descricao: `${nome} usado à venda na LR Motors, Vila Verde (Braga). ${[v.ano, v.km != null ? nKm(v.km) : null, v.combustivel, v.caixa].filter(Boolean).join(' · ')}. ${precoTexto(v)}, com garantia.`,
    og: cartaoDe(v),   // a capa da viatura em JPEG — ver cartaoDe()
    corpo,
    jsonld: [
      produtoLD,
      /* O Offer aponta para o vendedor por @id; sem o AutoDealer na mesma
         página, essa referência ficava pendurada. */
      standLD,
      migalhasLD([{ nome: 'Início', href: '' }, { nome: 'Viaturas', href: 'viaturas/' }, { nome: nome }]),
    ],
  });
}

function paginaContactos() {
  const s = def.stand;
  /* Uma linha por número, cada uma com a nota do custo da chamada da rede dele,
     mesmo que dois sejam do mesmo tipo e a nota se repita (DL 59/2021: a
     informação tem de estar junto de CADA número). Sem o telefone 2, só o 1 —
     antes ficava «961 053 363 · » com uma ligação vazia. */
  const telefones = TELEFONES.map((t) => `<li>${ic.tel}<span><b><a href="${esc(t.href)}">${esc(t.texto)}</a></b>
            <small>(${esc(t.nota)})</small></span></li>`).join('\n          ');
  const email = EMAIL ? `
          <li>${ic.email}<span><b><a href="${esc(`mailto:${EMAIL}`)}">${esc(EMAIL)}</a></b></span></li>` : '';
  const corpo = `
<section class="secao">
  <div class="envolve">
    <nav class="migalhas" aria-label="Migalhas"><a href="${u('')}">Início</a> <span>›</span> <span aria-current="page">Contactos</span></nav>
    <!-- Mesmo painel da secção «Venha ver ao vivo» da página inicial: o mapa
         encostado ao bordo e a preencher a altura toda. Antes era uma caixa
         baixa à direita, com meia página de branco por baixo. -->
    <div class="visita">
      <div class="visita__info">
        <p class="sobretitulo">Falar connosco</p>
        <h1 class="h-secao">Contactos e localização</h1>
        <p class="visita__lead">Passe pelo stand, ligue-nos ou mande mensagem. Respondemos no próprio dia.</p>

        <ul class="visita__factos">
          <li>${ic.pin}<span><b>${esc(s.morada)}</b><br>${localidadeDoStand()}</span></li>
          ${telefones}
          <li>${ic.zap}<span><b><a href="${esc(waMe())}" rel="noopener">WhatsApp</a></b>
            <small>Mande a matrícula ou o modelo que procura</small></span></li>${email}
        </ul>

        <ul class="horario horario--visita" id="horario-contactos">
          ${HORARIO.map((h) => `<li data-dias="${esc(h.dias)}"><span>${esc(h.dias)}</span><span>${esc(h.horas)}</span></li>`).join('')}
        </ul>

        ${notaVisita()}
        <div class="visita__acoes">
          <a class="btn btn--principal" href="${esc(TELEFONE_1.href)}">${ic.tel} Ligar agora</a>
          <a class="btn btn--contorno" href="${esc(COMO_CHEGAR)}"
             target="_blank" rel="noopener">${ic.pin} Como chegar</a>
        </div>
        <p class="nota-chamada">(${esc(TELEFONE_1.nota)})</p>
      </div>
      <div class="visita__mapa">${mapa()}</div>
    </div>
  </div>
</section>`;
  return pagina({
    pag: 'contactos/',
    titulo: 'Contactos — LR Motors, Vila Verde (Braga)',
    descricao: `Stand LR Motors em ${s.morada}, ${s.codigo_postal} ${s.localidade}. ${TELEFONES.length > 1 ? 'Telefones' : 'Telefone'} ${TELEFONES.map((t) => t.texto).join(' e ')}. Horário e mapa.`,
    corpo,
    jsonld: [standLD, migalhasLD([{ nome: 'Início', href: '' }, { nome: 'Contactos' }])],
  });
}

function paginaServicos() {
  const item = (icone, t, p) => `<div class="carta"><div class="carta__icone">${icone}</div><h3>${t}</h3><p>${p}</p></div>`;
  const corpo = `
<section class="secao">
  <div class="envolve">
    <nav class="migalhas" aria-label="Migalhas"><a href="${u('')}">Início</a> <span>›</span> <span aria-current="page">Serviços</span></nav>
    <p class="sobretitulo">O que fazemos</p>
    <h1 class="h-secao">Mais do que vender carros</h1>
    <p class="lead lead--pagina">Compramos, vendemos e trocamos — e temos oficina de mecânica própria, o que
      significa que cada viatura que sai daqui passou pelas nossas mãos.</p>
    <div class="cartas cartas--tres">
      ${item(ic.chave, 'Venda de viaturas', 'Carros, motos e todo-o-terreno, nacionais e importados, verificados antes de entrar em stock.')}
      ${item(ic.troca, 'Retoma', 'Avaliamos o seu usado no momento e abatemos o valor no carro que levar.')}
      ${item(ic.cartao, 'Financiamento', 'Simulação gratuita e sem compromisso, com resposta no próprio dia.')}
      ${item(ic.ferramenta, 'Oficina de mecânica', 'Mecânica geral e manutenção, na nossa oficina. Também para quem não comprou aqui.')}
      ${item(ic.escudo, 'Garantia incluída', 'Garantia legal de conformidade em todas as viaturas, nos termos do DL 84/2021. O prazo fica escrito no contrato.')}
      ${item(ic.pin, 'Tratamos da papelada', 'Transferência de propriedade e registo tratados por nós.')}
    </div>
  </div>
</section>

<!-- Os passos. A pergunta que falta responder numa página de serviços não é «o
     que fazem» — é «o que me acontece a mim se eu for aí». Quatro passos, uma
     linha cada, numerados. -->
<section class="secao secao--tenue">
  <div class="envolve">
    <p class="sobretitulo">Do primeiro contacto às chaves</p>
    <h2 class="h-secao h-secao--espaco">Como funciona</h2>
    <ol class="passos">
      <li class="passo"><span class="passo__n">1</span>
        <h3>Escolhe</h3><p>Veja o stock no site ou passe pelo stand. Sem marcação.</p></li>
      <li class="passo"><span class="passo__n">2</span>
        <h3>Experimenta</h3><p>Prova na estrada e a viatura vista por baixo, na nossa oficina.</p></li>
      <li class="passo"><span class="passo__n">3</span>
        <h3>Fechamos as contas</h3><p>Retoma avaliada na hora e financiamento simulado sem compromisso.</p></li>
      <li class="passo"><span class="passo__n">4</span>
        <h3>Leva o carro</h3><p>Tratamos do registo e da transferência. Sai daqui com tudo em ordem.</p></li>
    </ol>
  </div>
</section>

<section class="secao">
  <div class="envolve">
    <div class="faixa-cta">
      <div>
        <h2 class="h-secao">Quer ver o que temos?</h2>
        <p>Stock atualizado. Se não estiver cá, procuramos por si.</p>
      </div>
      <div class="faixa-cta__acoes">
        <a class="btn btn--principal" href="${u('viaturas/')}">Ver as viaturas ${ic.seta}</a>
        <a class="btn btn--zap" href="${esc(waMe())}" rel="noopener">${ic.zap} Dizer o que procuro</a>
      </div>
    </div>
  </div>
</section>`;
  return pagina({
    pag: 'servicos/',
    titulo: 'Serviços — venda, retoma, financiamento e oficina | LR Motors',
    descricao: 'Venda de carros, motos e off-road, retoma do seu usado, financiamento e oficina de mecânica própria em Vila Verde, Braga.',
    corpo,
    jsonld: [migalhasLD([{ nome: 'Início', href: '' }, { nome: 'Serviços' }])],
  });
}

function paginaSobre() {
  const corpo = `
<section class="secao">
  <div class="envolve">
    <nav class="migalhas" aria-label="Migalhas"><a href="${u('')}">Início</a> <span>›</span> <span aria-current="page">Sobre nós</span></nav>
    <div class="contacto contacto--sobre">
      <div>
        <p class="sobretitulo">Quem somos</p>
        <h1 class="h-secao">${esc(def.textos.sobre_titulo)}</h1>
        <p class="lead lead--pagina">${esc(def.textos.sobre_texto)}</p>
        <div class="hero__acoes">
          <a class="btn btn--principal" href="${u('viaturas/')}">Ver o stock ${ic.seta}</a>
          <a class="btn btn--contorno" href="${u('contactos/')}">Contactos</a>
        </div>
      </div>
      <div>
        <!-- As medidas TÊM de bater certo com a fotografia: o browser reserva o
             espaço pela proporção que estes atributos declaram, e a foto nova é
             4:3 deitada, não 4:5 em pé como a anterior. Com os números antigos
             a página saltava quando a imagem acabava de carregar. -->
        <img class="foto-emoldurada foto-emoldurada--media" src="${u('assets/img/stand-960.webp')}"
             srcset="${u('assets/img/stand-960.webp')} 960w, ${u('assets/img/stand-1600.webp')} 1600w"
             sizes="(max-width: 900px) 92vw, 560px"
             alt="Stand da LR Motors em Vila Verde, com viaturas em exposição e a tabuleta da marca"
             width="1600" height="1200" loading="lazy" decoding="async">
      </div>
    </div>
  </div>
</section>`;
  return pagina({
    pag: 'sobre/',
    titulo: 'Sobre a LR Motors — stand de automóveis em Vila Verde, Braga',
    descricao: 'A LR Motors vende carros em Vila Verde desde 2015. Carros, motos e off-road, com oficina de mecânica própria.',
    corpo,
    jsonld: [standLD, migalhasLD([{ nome: 'Início', href: '' }, { nome: 'Sobre nós' }])],
  });
}

/* ------------------------------------------------------------------ escrita */
/* Que ficheiros das pastas de fotografias vão mesmo para o ar.
   ---------------------------------------------------------------------------
   assets/fotos/ é o que o site serve e vai quase inteiro. A BIBLIOTECA
   (assets/veiculos/) fica no repositório para o backoffice a mostrar, mas
   praticamente nada dela é publicado — são duas coisas que estiveram no ar sem
   ninguém decidir isso:

   1. O que o cliente carrega no backoffice sem abrir primeiro a pasta de uma
      viatura fica solto na raiz. Não pertence a anúncio nenhum, mas o site
      copiava a pasta inteira e servia-o à mesma — aconteceu com uma fotografia
      do conta-quilómetros de um Peugeot, que esteve no ar em
      lrmotorsautomoveis.pt sem estar em anúncio nenhum. A regra vale agora para
      os dois lados: uma foto solta que não esteja em uso não vai, nem ela nem
      as variantes que o script lhe gerou.

   2. O ficheiro ORIGINAL, tal como saiu do telemóvel. O site nunca o usa —
      serve sempre as variantes -480/-960/-1600 — mas ele seguia na mesma:
      vários MB por fotografia, e com os metadados do telemóvel, coordenadas
      de GPS incluídas, que o Pillow deixa cair ao gerar as variantes. Só vai
      quando ainda não tiver variantes, para uma foto acabada de carregar
      aparecer à mesma enquanto a Action não corre — é o mesmo caso que fotos()
      já trata. */
const semSufixo = (nome) => nome.replace(/\.[a-z0-9]+$/i, '').replace(/-(?:480|960|1600)$/, '');

/* Fotos que alguma viatura aponta para a RAIZ das pastas de fotografias.
   Normalmente nenhuma, mas o backoffice deixa lá gravar e fotos() aceita-o,
   portanto não se deita fora o que está mesmo a ser usado. */
const soltasEmUso = new Set(todas
  .flatMap((v) => (Array.isArray(v.fotos) ? v.fotos : []))
  .map((c) => String(c).replace(/^\/+/, ''))
  .filter((c) => new RegExp(`^(?:${BIBLIOTECA}|${DERIVADAS})/[^/]+$`).test(c))
  .map((c) => semSufixo(c.split('/').pop())));

const naoPublicados = [];

function publicavel(origem) {
  const rel = relative(RAIZ, origem).split(sep).join('/');
  const daBiblioteca = rel.startsWith(BIBLIOTECA + '/');
  if (!daBiblioteca && !rel.startsWith(DERIVADAS + '/')) return true;

  /* As PASTAS passam sempre. Dizer que não a uma pasta faz o cpSync não descer
     lá dentro, e perde-se o anúncio inteiro de uma vez — fotografias e cartão
     de partilha. Decide-se por statSync e não pelo nome: o teste anterior era
     «não tem ponto, logo é pasta», e uma pasta chamada «patrol 3.0» ou
     «carro-2.0-tdi» passava por ficheiro. Nomes assim são o normal aqui — o
     próprio backoffice dá «0.9 TCE Expression» como exemplo de versão — e o
     cliente cria as pastas à mão na biblioteca. */
  if (statSync(origem).isDirectory()) return true;

  const resto = rel.slice((daBiblioteca ? BIBLIOTECA : DERIVADAS).length + 1);
  const nome = resto.split('/').pop();
  const base = semSufixo(nome);

  /* Caso 0: só imagens. Quem grava conteúdo escreve nestas pastas — o Pages
     CMS aceita qualquer ficheiro no Media — e o site servia tudo o que lá
     estivesse, e na ORIGEM DO SITE: um .html ou um .svg na pasta de uma viatura
     corria JavaScript em nome de lrmotorsautomoveis.pt. Daqui só saem jpg,
     jpeg, png e webp, o que o scripts/otimizar-imagens.py prepara e os browsers
     mostram. (O .heic que ele aceita, o Pillow da publicação não o lê: sairia
     o ficheiro do telemóvel em bruto, com as coordenadas.) O resto fica de fora
     e avisa no registo da publicação. */
  if (!IMAGEM_PUBLICAVEL.test(nome)) {
    console.warn(umaLinha(`  !! ${rel}: não é uma fotografia (só vão para o site jpg, jpeg, png e webp) — fica de fora`));
    naoPublicados.push(`${rel} (não é uma fotografia)`);
    return false;
  }

  /* Caso 1: solto na raiz, que é onde o backoffice grava quando não se abre
     primeiro a pasta de uma viatura. Vale para a fotografia e para as variantes
     que ela deu — a regra é a mesma nas duas pastas, e é por isso que `base`
     leva o sufixo de largura fora. Os cartões de partilha não passam por aqui:
     vivem em assets/fotos/partilha/, que é uma subpasta. */
  if (!resto.includes('/')) {
    if (!soltasEmUso.has(base)) {
      naoPublicados.push(`${rel} (não pertence a nenhuma viatura)`);
      return false;
    }
  }

  /* Caso 2: o ficheiro ORIGINAL, que o site nunca usa — serve sempre as
     variantes. Só segue quando ainda não as tiver, para uma foto acabada de
     carregar aparecer enquanto a Action não corre. Vale na raiz e dentro das
     pastas: uma foto em uso na raiz também não tem que levar para o ar os
     vários MB e os metadados do telemóvel. */
  if (!daBiblioteca) return true;
  const temVariantes = ficheirosDe(pastaDerivada(dirname(rel))).includes(`${base}-1600.webp`);
  if (temVariantes) naoPublicados.push(`${rel} (original; o site usa as variantes)`);
  return !temVariantes;
}

function escrever(caminho, html) {
  const destino = join(SAIDA, caminho);
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, html, 'utf8');
}

function main() {
  rmSync(SAIDA, { recursive: true, force: true });
  mkdirSync(SAIDA, { recursive: true });

  cpSync(join(RAIZ, 'assets'), join(SAIDA, 'assets'), { recursive: true, filter: publicavel });

  /* /favicon.ico na raiz: é onde os browsers e os robôs o procuram quando a
     página não diz nada (antes dava 404). O ícone é o do Notion (_fonte/icone-512.png). */
  cpSync(join(RAIZ, 'assets', 'img', 'favicon.ico'), join(SAIDA, 'favicon.ico'));

  /* /fotos/ ERA A FERRAMENTA DAS FOTOGRAFIAS: reduzia-as no telemóvel e
     mandava-as para a biblioteca por um Worker, com uma chave pessoal do
     GitHub e uma senha guardada no browser. Desde a troca para o painel (out
     2026) as fotografias carregam-se lá, e o endereço antigo — que o stand
     tem guardado no telemóvel — leva ao painel. O GitHub Pages não faz
     reencaminhamentos: é uma página mínima, com refresh a zero segundos (com
     atraso ficava uma entrada a mais no histórico, e o Voltar prendia), a
     ligação à vista para quem tenha o refresh desligado, sem JavaScript, e
     fora dos motores de busca (noindex aqui; Disallow no robots.txt). */
  escrever('fotos/index.html', `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex, nofollow">
<title>Fotografias — painel da LR Motors</title>
<meta http-equiv="refresh" content="0; url=${esc(PAINEL)}">
</head>
<body style="font-family:system-ui,sans-serif;padding:2rem;text-align:center;color:#0E1726">
<p><strong>As fotografias das viaturas carregam-se agora no painel.</strong></p>
<p><a href="${esc(PAINEL)}" rel="nofollow">Abrir o painel da LR Motors</a></p>
</body>
</html>
`);

  /* O CNAME tem de ir DENTRO do que é publicado. Com o deploy por Actions, o
     que segue para o Pages é só este directório: o domínio configurado nas
     definições aguenta-se, mas basta alguém lá mexer para o perder, e o
     ficheiro é a forma de o deixar escrito no próprio site. Está na raiz do
     repositório para quem mudar de domínio ter um sítio óbvio onde tocar. */
  if (existsSync(join(RAIZ, 'CNAME'))) {
    cpSync(join(RAIZ, 'CNAME'), join(SAIDA, 'CNAME'));
  }

  escrever('index.html', paginaInicial());
  escrever('viaturas/index.html', paginaViaturas());
  escrever('contactos/index.html', paginaContactos());
  escrever('servicos/index.html', paginaServicos());
  escrever('sobre/index.html', paginaSobre());
  /* Página de detalhe só para as que estão à venda. Uma vendida não tem para
     onde levar: sem preço e sem descrição, a página ficava a repetir o que o
     cartão já diz. O endereço antigo não fica a dar 404 — ver o stub logo a
     seguir. */
  for (const v of aVenda) escrever(`viaturas/${v.slug}/index.html`, paginaViatura(v));

  /* Os endereços das vendidas não desaparecem, reencaminham.
     -------------------------------------------------------------------------
     Estas páginas estiveram no ar e no sitemap, e o stand PARTILHA links de
     viaturas por WhatsApp — há links destes guardados em conversas e talvez
     indexados. Um 404 seco castigava quem guardou o link por uma coisa que não
     fez. Como o carro continua visível na listagem, mandá-lo para lá não é
     enganar ninguém: é levá-lo ao sítio onde a viatura ainda está, agora como
     histórico.

     Num alojamento estático não há 301, por isso é `<meta refresh>` a zero
     segundos com `rel=canonical` — que é o que o Google lê como mudança
     permanente — mais uma ligação visível para quem tenha o refresh desligado.
     Fora do sitemap, claro.

     SEM `noindex`, e é deliberado: `noindex` junto com um `canonical` é um sinal
     contraditório («não indexes isto» + «indexa aquilo em vez disto»), e o
     Google pode aplicar o noindex ao DESTINO do canonical. O destino aqui é
     /viaturas/, a página mais importante do site a seguir à inicial. O refresh
     imediato já basta para o stub não ficar nos resultados. */
  /* A âncora só existe se a secção existir. `mostrar_vendidos` é um interruptor
     do backoffice: o cliente desliga-o e a secção «Já vendidas» deixa de ser
     desenhada, e com ela desaparecem os `id` dos cartões. O `#v-<slug>` ficava a
     apontar para um id que não está na página, e quem viesse de um link antigo
     caía no topo da listagem sem perceber porquê. Com o interruptor desligado o
     reencaminhamento é para a listagem e pronto — o texto do stub já diz que a
     viatura foi vendida. */
  const haSeccaoVendidas = vendidas.length > 0 && !!def.opcoes.mostrar_vendidos;

  for (const v of vendidas) {
    /* SEM `rel=canonical`, e é escolha e não esquecimento. Um canonical declara
       que duas páginas são substancialmente o mesmo conteúdo, e quarenta
       palavras a dizer «este carro foi vendido» não são a listagem do stock.
       O `<meta refresh>` a zero segundos já é lido pelo Google como
       reencaminhamento permanente, que é o sinal de canonicalização mais forte
       que existe — o canonical por cima só acrescentava uma declaração falsa.

       O endereço absoluto fica só no `og:url`, para as pré-visualizações. O
       reencaminhamento e a ligação visível vão em caminho do site, para o stub
       funcionar onde quer que o site esteja (domínio, github.io de recurso,
       servidor local). Dei por isto a testar em local — o stub atirava o
       browser para fora do servidor de testes e eu ia a acreditar que a âncora
       estava partida. */
    const destino = abs('viaturas/');
    const comAncora = u('viaturas/') + (haSeccaoVendidas ? `#v-${v.slug}` : '');

    /* O cartão de partilha vem com o stub, e não é um extra: a razão de existir
       deste stub são os links partilhados por WhatsApp. Sem `og:image`, voltar
       a partilhar um link antigo dava uma pré-visualização vazia — pior do que
       antes de haver stub. É o mesmo cartão que a página tinha, com o mesmo
       recuo para o logótipo quando ainda não foi gerado. */
    const cartao = cartaoDe(v) ?? abs('assets/img/og.jpg');
    /* «Esta viatura já foi vendida» e não «O X foi vendido»: o género do artigo
       e do particípio teria de acompanhar o modelo — «O BMW», mas «A Smart» —
       e escrevê-lo à mão dava frases erradas mal entrasse a marca seguinte.
       Concordar com «viatura» é sempre certo, e é o que o cartão já diz. */
    /* A visita conta-se no stub, antes do salto: a listagem já só veria este site como origem. */
    const legenda = 'Esta viatura já foi vendida. Veja as viaturas em stock na LR Motors, em Vila Verde.';

    escrever(`viaturas/${v.slug}/index.html`, `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(tituloLongo(v))} — vendido | LR Motors</title>
<meta name="description" content="${esc(legenda)}">
<script>try { if (!navigator.webdriver) navigator.sendBeacon('/visita', JSON.stringify({ c: location.pathname, o: document.referrer ? new URL(document.referrer).hostname : '' })); } catch (e) {}</script>
<meta http-equiv="refresh" content="0; url=${esc(comAncora)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(tituloLongo(v))} — vendido">
<meta property="og:description" content="${esc(legenda)}">
<meta property="og:image" content="${esc(cartao)}">
<meta property="og:url" content="${esc(destino)}">
<meta name="twitter:card" content="summary_large_image">
</head>
<body style="font-family:system-ui,sans-serif;padding:2rem;text-align:center;color:#0E1726">
<p><strong>${esc(tituloLongo(v))}</strong></p>
<p>Esta viatura já foi vendida.</p>
<p><a href="${esc(comAncora)}">Ver as viaturas em stock</a></p>
</body>
</html>
`);
  }

  /* páginas legais: markdown simples convertido no build, com os dados do
     stand nos marcadores (ver PAGINAS_LEGAIS, mais abaixo) */
  for (const { destino, meta, md } of PAGINAS_LEGAIS) {
    escrever(destino, pagina({
      pag: destino.replace('index.html', ''),
      titulo: `${meta.titulo} | LR Motors`,
      descricao: meta.descricao ?? meta.titulo,
      corpo: `<div class="envolve"><article class="texto">${preencherMarcadores(marcarDown(md))}</article></div>`,
    }));
  }

  /* sitemap + robots */
  const urls = ['', 'viaturas/', 'servicos/', 'sobre/', 'contactos/',
    'privacidade/', 'termos/', 'garantia/', 'resolucao-de-litigios/',
    /* Só as que têm página a sério. No lugar das vendidas ficaram stubs de
       reencaminhamento: pô-los no sitemap era pedir ao Google que fosse buscar
       páginas cujo único conteúdo é «vai antes ali». */
    ...aVenda.map((v) => `viaturas/${v.slug}/`)];
  const hoje = new Date().toISOString().slice(0, 10);
  escrever('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((p) => `  <url><loc>${esc(abs(p))}</loc><lastmod>${hoje}</lastmod></url>`).join('\n')}
</urlset>
`);
  /* /fotos/ é só o caminho para o painel (o endereço da ferramenta antiga das
     fotografias) — não é conteúdo do stand e não tem nada que aparecer numa
     pesquisa pela LR Motors. */
  escrever('robots.txt',
    `User-agent: *\nAllow: /\nDisallow: /fotos/\n\nSitemap: ${abs('sitemap.xml')}\n`);
  escrever('404.html', pagina({
    pag: '404.html', titulo: 'Página não encontrada | LR Motors',
    descricao: 'A página que procura não existe.',
    corpo: `<section class="secao"><div class="envolve vazio">
      <h3 style="font-size:1.6rem">Não encontrámos esta página</h3>
      <p>Pode ter sido removida, ou o endereço está errado.</p>
      <a class="btn btn--principal" href="${u('viaturas/')}">Ver as viaturas ${ic.seta}</a>
    </div></section>`,
  }));
  writeFileSync(join(SAIDA, '.nojekyll'), '');

  avisosLegais();

  console.log(`gerado em _site/`);
  console.log(`  ${publicadas.length} viaturas publicadas (${todas.length - publicadas.length} em rascunho)`);
  console.log(`  ${urls.length} páginas no sitemap`);
  console.log(`  base: ${BASE || '/'}   site: ${SITE}`);
  if (naoPublicados.length) {
    const n = naoPublicados.length;
    console.log(`\n  ${n} ficheiro${n === 1 ? '' : 's'} ficou fora do site:`
      .replace('ficou', n === 1 ? 'ficou' : 'ficaram'));
    for (const f of naoPublicados) console.log(umaLinha(`    - ${f}`));
  }
}

/* AS GUARDAS DA BIBLIOTECA, EM MODO AVISAR (grupo 1 da auditoria de out 2026;
   decisão do grupo 4: nos sites já no ar avisa-se, não se bloqueia).
   ---------------------------------------------------------------------------
   · a identificação do vendedor (DL 7/2004, art. 10.º; CSC, art. 171.º): o que
     falta — hoje o email e a conservatória — sai no registo da publicação, para
     o Renato o pedir ao cliente; nada pára;
   · cada viatura à venda passa pelo verificarProduto da biblioteca, e só a
     parte do preço conta aqui (fabricante e referência são das lojas, não de um
     stand): um «Sob consulta» é «não vendável: sem preço» (DL 138/90). A
     viatura NÃO se esconde: fica no site como está, e o aviso fica no registo;
   · as descrições passam pelo procurarFrasesProibidas: «garantia incluída no
     preço», «dados carecem de confirmação» e as outras frases que vendem um
     direito legal como vantagem ou tentam afastar a conformidade (DL 57/2008,
     art. 8.º; DL 84/2021). Avisa-se por viatura; o texto é do dono e não se
     apaga daqui — tirar as frases é do grupo 2, com o cliente avisado. */
function avisosLegais() {
  const avisos = [];
  const formaJuridica = /unipessoal/i.test(def.empresa.forma_juridica || '') ? 'unipessoal'
    : /quotas|lda/i.test(def.empresa.forma_juridica || '') ? 'lda'
      : /an[óo]nima|\bs\.?a\.?\b/i.test(def.empresa.forma_juridica || '') ? 'sa' : undefined;
  const ident = verificarIdentificacao({
    nome: def.empresa.denominacao_social,
    formaJuridica,
    nif: def.empresa.nif,
    morada: MORADA_NUMA_LINHA,
    email: EMAIL,
    telefone: TELEFONE_1.numero,
    sociedade: { sede: enderecoDe(SEDE), conservatoria: def.empresa.conservatoria, matricula: def.empresa.nif, capital: def.empresa.capital_social },
  }, { modo: 'avisar', ecra: 'Dados do stand › Dados legais da empresa' });
  for (const p of ident.problemas) avisos.push(`identificação (${p.campo}): ${p.mensagem}`);

  for (const v of aVenda) {
    const produto = verificarProduto({ nome: tituloLongo(v), aVenda: true, preco: v.preco }, { modo: 'avisar' });
    for (const p of produto.problemas.filter((x) => x.campo === 'preco')) avisos.push(`viaturas/${v.slug}: ${p.mensagem}`);
    for (const f of procurarFrasesProibidas(v.descricao)) avisos.push(`viaturas/${v.slug} (descrição): «${f.frase}» — ${f.contexto}`);
  }

  if (!avisos.length) return;
  console.warn(`\n  ${avisos.length} aviso${avisos.length === 1 ? '' : 's'} da biblioteca legal (legal-comum, só avisa — nada ficou de fora):`);
  for (const a of avisos) console.warn(umaLinha(`    !! ${a}`));
}

/* ------------------------------------------- os dados nas páginas legais */
/* OS DADOS DO STAND NAS PÁGINAS LEGAIS.
   ---------------------------------------------------------------------------
   Os Termos, a Política de privacidade e a Garantia tinham a denominação, a
   forma jurídica, o capital, o NIF, o CAE, a sede e os telefones ESCRITOS À MÃO
   nos ficheiros de conteudo/, e o gerador não os via: o dono mudava o telefone
   no backoffice e as páginas onde a lei manda estar um contacto (DL 7/2004,
   art. 10.º) ficavam com o antigo — e um fixo lá ficava a dizer «rede móvel».
   A «Sede social» e o capital, o CAE e a forma jurídica nem chegavam ao site.
   Agora os ficheiros escrevem {{marcadores}}, que se preenchem daqui:

   · um marcador que não existe PÁRA a construção, com o ficheiro e a lista dos
     que existem (é uma gralha no conteúdo, e um «{{telefone_l}}» publicado
     numa página legal é pior do que não publicar);
   · um obrigatório vazio também pára (os dados legais: as regras já não os
     deixam chegar aqui vazios; isto é para quem corra o gerador à mão);
   · numa linha de lista («- CAE {{empresa.cae}}»), um marcador vazio tira a
     linha inteira — sem CAE não fica «CAE » sozinho, e sem email não há linha
     do email;
   · os valores entram DEPOIS do markdown, escapados: um asterisco ou um
     «[x](…)» num dado do stand é texto, nunca formatação nem uma ligação.

   A SEDE é a «Sede social» dos Dados do stand quando está preenchida (e é
   outra morada); sem ela, é a do stand — os Termos dizem então «Sede e stand»,
   como sempre disseram. */
const sedeSocial = def.sede_social && typeof def.sede_social === 'object' && !Array.isArray(def.sede_social) ? def.sede_social : {};
const enderecoDe = (m) => [m.morada, [m.codigo_postal, m.localidade].filter(temTexto).map((x) => x.trim()).join(' '), m.distrito]
  .filter(temTexto).map((x) => x.trim()).join(', ');
const SEDE_A_PARTE = ['morada', 'codigo_postal', 'localidade'].some((k) => temTexto(sedeSocial[k]))
  && enderecoDe(sedeSocial) !== enderecoDe(def.stand);
const SEDE = SEDE_A_PARTE ? sedeSocial : def.stand;
/* O FORNECEDOR DA CAIXA DE EMAIL, para a tabela dos destinatários da política
   de privacidade: só quando há email, e pelo domínio dele (um @gmail.com é a
   Google, um @outlook.pt é a Microsoft, um @sapo.pt o SAPO). Outro domínio —
   o próprio, por exemplo — fica «por indicar», e a tabela diz «Por confirmar». */
function fornecedorDeEmail(email) {
  const dominio = String(email || '').split('@')[1]?.toLowerCase() ?? '';
  if (!dominio) return {};
  if (/^(gmail|googlemail)\.com$/.test(dominio)) return { email: 'google' };
  if (/^(outlook|hotmail|live|msn)\.(com|pt)$/.test(dominio)) return { email: 'microsoft' };
  if (/^(sapo|mail\.telepac|netcabo|meo)\.pt$/.test(dominio)) return { email: 'sapo' };
  return { email: 'outro', emailNome: `Fornecedor da caixa de correio de @${dominio}` };
}
/* A configuração do site para a privacidade (destinatariosHtml, da biblioteca):
   os terceiros que recebem MESMO dados — a Cloudflare (alojamento e DNS), o Google (o
   mapa, só depois do clique), a Meta (o WhatsApp, e as páginas de Instagram e
   Facebook em co-responsabilidade) e a caixa de email, quando existir. Nada de
   analytics, pagamentos nem envio de emails: o site não os tem. */
const PRIVACIDADE = {
  alojamento: 'cloudflare',
  dns: 'cloudflare',
  mapas: 'google',
  whatsapp: WHATSAPP !== '',
  instagram: REDES.instagram !== '',
  facebookPage: REDES.facebook !== '',
  manutencao: { nome: 'R-Digital' },
  repositorioPublico: true,
  ...fornecedorDeEmail(EMAIL),
};

/* O CONCELHO DO STAND, para o centro de arbitragem (ralHtml): escrito aqui, e
   não lido da morada, porque a localidade da morada pode ser a freguesia
   («Prado», que é de Vila Verde) e a biblioteca lança erro num concelho que não
   conhece, em vez de adivinhar. A página de litígios diz o mesmo concelho. Se o
   stand mudar de concelho, muda-se aqui e no conteudo/resolucao-de-litigios.md. */
const CONCELHO_DO_STAND = 'Vila Verde';

/* nome → [valor, o campo do backoffice quando é obrigatório, { html }]
   `html: true` é para as peças da biblioteca que já vêm em HTML (a tabela dos
   destinatários, o bloco dos centros de arbitragem): entram tal e qual, fora de
   um <p>, em vez de escapadas como um dado do stand. */
const MARCADORES = new Map(Object.entries({
  'empresa.denominacao_social': [def.empresa.denominacao_social, 'Dados legais da empresa › Denominação social'],
  'empresa.nome_comercial': [def.empresa.nome_comercial],
  'empresa.forma_juridica': [def.empresa.forma_juridica, 'Dados legais da empresa › Forma jurídica'],
  'empresa.capital_social': [def.empresa.capital_social, 'Dados legais da empresa › Capital social'],
  'empresa.nif': [def.empresa.nif, 'Dados legais da empresa › NIF'],
  'empresa.cae': [def.empresa.cae],
  'empresa.conservatoria': [def.empresa.conservatoria],
  'sede.rotulo': [SEDE_A_PARTE ? 'Sede' : 'Sede e stand'],
  'sede.endereco': [enderecoDe(SEDE), 'Morada do stand (ou Sede social)'],
  'sede.morada': [SEDE.morada],
  'sede.codigo_postal': [SEDE.codigo_postal],
  'sede.localidade': [SEDE.localidade],
  'stand.endereco_se_a_sede_e_outra': [SEDE_A_PARTE ? enderecoDe(def.stand) : ''],
  'telefones': [TELEFONES_EM_TEXTO],
  'telefone_1.texto': [TELEFONE_1.texto],
  'telefone_1.nota': [TELEFONE_1.nota],
  'contactos.email': [EMAIL],
  /* «, por email para x@y» quando há email; sem ele, nada (a frase fecha-se
     com «ou presencialmente no stand»). */
  'contactos.email_frase': [EMAIL ? `, por email para ${EMAIL}` : ''],
  /* As peças da biblioteca legal-comum nas páginas legais (grupo 1 da
     auditoria de out 2026): as frases da garantia como a lei as diz, os centros
     de arbitragem do concelho do stand (Vila Verde → CIAB, mais o CNIACC
     supletivo, com a frase do domicílio do consumidor), e a tabela de quem
     recebe mesmo dados, com a base de cada transferência. */
  'garantia.bens': [GARANTIA_BENS],
  'garantia.usados_18': [GARANTIA_USADOS_18],
  'ral.html': [legal('ral', ralHtml({ ambito: 'local', concelhos: [CONCELHO_DO_STAND] })), undefined, { html: true }],
  'privacidade.destinatarios': [legal('privacidade', destinatariosHtml(PRIVACIDADE)), undefined, { html: true }],
  'privacidade.frases': [frasesPrivacidade(PRIVACIDADE).join(' ')],
}).map(([nome, [valor, obrigatorio, extra = {}]]) => [nome, { valor: valor === undefined || valor === null ? '' : String(valor).trim(), obrigatorio, html: extra.html === true }]));
const RE_MARCADOR = /\{\{\s*([^{}\s]+)\s*\}\}/g;
function semMarcadoresPartidos(md, ficheiro) {
  const parar = (porque) => {
    console.error(`\nERRO: conteudo/${ficheiro}: ${porque}\n`);
    process.exit(1);
  };
  return md.split('\n').filter((linha) => {
    const nomes = [...linha.matchAll(RE_MARCADOR)].map((m) => m[1]);
    for (const nome of nomes) {
      const m = MARCADORES.get(nome);
      if (!m) parar(`o marcador «{{${nome}}}» não existe. Os que existem: ${[...MARCADORES.keys()].join(', ')}.`);
      if (!m.valor && m.obrigatorio) parar(`«{{${nome}}}» está vazio — preencha «${m.obrigatorio}» nos Dados do stand (é obrigatório por lei).`);
    }
    return !(/^\s*- /.test(linha) && nomes.some((n) => !MARCADORES.get(n).valor));
  }).join('\n');
}
/* Depois do markdown: o valor escapado, por função (um «$» num dado não é um
   padrão de substituição) e numa passagem só (um valor com «{{…}}» lá dentro
   não se volta a ler). Um marcador de HTML (as peças da biblioteca) entra sem
   escapar, e sai de dentro do <p> em que o markdown o embrulhou: uma tabela
   dentro de um parágrafo não é HTML válido. */
const RE_MARCADOR_EM_P = /<p>(\{\{\s*([^{}\s]+)\s*\}\})<\/p>/g;
const preencherMarcadores = (html) => html
  /* Um parágrafo que é só um marcador: sai o <p> se o valor é HTML, e sai o
     parágrafo inteiro se o valor está vazio (não fica um <p></p> na página). */
  .replace(RE_MARCADOR_EM_P, (tudo, marcador, nome) => (!MARCADORES.get(nome)?.valor ? '' : MARCADORES.get(nome).html ? marcador : tudo))
  .replace(RE_MARCADOR, (_, nome) => (MARCADORES.get(nome).html ? MARCADORES.get(nome).valor : esc(MARCADORES.get(nome).valor)));
/* Lidas e conferidas antes de main() apagar o _site: um marcador partido pára
   a construção sem ter escrito nada. */
const PAGINAS_LEGAIS = Object.entries({
  'privacidade.md': 'privacidade/index.html',
  'termos.md': 'termos/index.html',
  'garantia.md': 'garantia/index.html',
  'resolucao-de-litigios.md': 'resolucao-de-litigios/index.html',
}).flatMap(([ficheiro, destino]) => {
  const caminho = join(RAIZ, 'conteudo', ficheiro);
  if (!existsSync(caminho)) return [];
  const bruto = readFileSync(caminho, 'utf8');
  const [, cab, md] = bruto.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [null, '', bruto];
  const meta = Object.fromEntries(cab.split('\n').filter(Boolean)
    .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  return [{ destino, meta, md: semMarcadoresPartidos(md, ficheiro) }];
});

/* Markdown mínimo: só o que as páginas legais usam. Não vale a pena uma
   dependência para converter títulos, listas e ligações. */
function marcarDown(md) {
  const linhas = md.split('\n');
  let html = '', lista = false;
  /* O negrito tem de ser convertido ANTES do itálico, senão a regra do itálico
     come o primeiro asterisco de cada par. Itálico e código entraram porque a
     página de privacidade passou a nomear uma chave de armazenamento, e sem
     eles saíam os asteriscos e as crases à vista no ecrã — saíam mesmo, foi
     assim que dei por isto. */
  const inline = (s) => esc(s)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  for (const l of linhas) {
    const t = l.trim();
    if (/^- /.test(t)) {
      if (!lista) { html += '<ul>'; lista = true; }
      html += `<li>${inline(t.slice(2))}</li>`; continue;
    }
    if (lista) { html += '</ul>'; lista = false; }
    if (!t) continue;
    if (/^### /.test(t)) html += `<h3>${inline(t.slice(4))}</h3>`;
    else if (/^## /.test(t)) html += `<h2>${inline(t.slice(3))}</h2>`;
    else if (/^# /.test(t)) html += `<h1>${inline(t.slice(2))}</h1>`;
    else if (/^_.*_$/.test(t)) html += `<p class="actualizado">${inline(t.slice(1, -1))}</p>`;
    else html += `<p>${inline(t)}</p>`;
  }
  if (lista) html += '</ul>';
  return html;
}

main();
