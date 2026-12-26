/* ==========================================================================
   LR MOTORS — comportamento do site
   Sem dependências. Tudo degrada com graça se o JavaScript falhar: a listagem
   já vem inteira no HTML, os filtros é que deixam de funcionar.
   ========================================================================== */
/* As visitas do site: a página e de onde se veio, sem cookies nem nada guardado no browser. Recarregar ou voltar atrás não é outra visita. */
try { if (!navigator.webdriver) navigator.sendBeacon('/visita', JSON.stringify({ c: location.pathname, o: /^(reload|back_forward)$/.test((performance.getEntriesByType('navigation')[0] || {}).type) ? location.hostname : document.referrer ? new URL(document.referrer).hostname : '' })); } catch (e) { /* contar nunca estraga a página */ }

(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ------------------------------------------------ cabeçalho que encolhe */
  /* O logótipo entra grande e encolhe ao descer, a acompanhar o dedo (o Renato,
     19 dez 2026: a subir depressa até ao topo, a cápsula chegava pequena e só
     depois crescia — «tem de ser fluido e ir direto para o sitio certo»).

     A posição é toda do CSS (`sticky` encaixados, ver o cabeçalho no
     estilo.css): se viesse daqui, chegava um fotograma atrasada e saltava. Daqui
     só vem o --p, de 0 a 1 enquanto se desce a diferença entre o cabeçalho
     grande e o pequeno (--topo-max e --topo-min no CSS), que faz o tamanho do
     logótipo. As medidas leem-se ao abrir, no resize, no load e quando muda o
     «reduzir movimento», nunca a cada fotograma; e só com o CSS carregado:
     medir antes dele fazia o Safari calcular os estilos sem o CSS, e o
     logótipo animava quando ele chegasse. Enquanto não houver medidas, volta a
     medir ao rolar.

     A sombra mais funda (a classe) continua com histerese — entra aos 90 px e
     só sai abaixo dos 40: sem ela, parar exactamente no limiar punha-a a
     piscar. */
  (function () {
    var topo = $('#topo');
    if (!topo) return;
    var ENCOLHE = 90, CRESCE = 40, encolhido = false;
    var folhas = $$('link[rel="stylesheet"]');
    var reduzir = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var encolher = 0, medido = false, pAgora = -1;
    function cssPronto() {
      for (var i = 0; i < folhas.length; i++) if (!folhas[i].sheet) return false;
      return true;
    }
    function medir() {
      if (!cssPronto()) return;
      var cs = getComputedStyle(topo);
      var max = parseFloat(cs.getPropertyValue('--topo-max'));
      var min = parseFloat(cs.getPropertyValue('--topo-min'));
      medido = isFinite(max) && isFinite(min);
      encolher = medido ? Math.max(0, max - min) : 0;
    }
    function avaliar() {
      var y = window.scrollY || document.documentElement.scrollTop;
      if (!encolhido && y > ENCOLHE) { encolhido = true; topo.classList.add('topo--encolhido'); }
      else if (encolhido && y < CRESCE) { encolhido = false; topo.classList.remove('topo--encolhido'); }
      if (!medido) medir();
      if (!medido) return;
      // sem diferença entre as alturas («reduzir movimento») fica logo pequeno
      var p = encolher ? Math.round(Math.min(1, Math.max(0, y / encolher)) * 1000) / 1000 : 1;
      if (p !== pAgora) { pAgora = p; topo.style.setProperty('--p', String(p)); }
    }
    function remedir() { medido = false; avaliar(); }
    window.addEventListener('scroll', avaliar, { passive: true });
    window.addEventListener('resize', remedir, { passive: true });
    window.addEventListener('load', remedir);
    folhas.forEach(function (l) { l.addEventListener('load', remedir); });
    if (reduzir && reduzir.addEventListener) reduzir.addEventListener('change', remedir);
    else if (reduzir && reduzir.addListener) reduzir.addListener(remedir);
    avaliar();
  })();

  /* ------------------------------------------------ menu de ecrã inteiro */
  (function () {
    var btn = $('#btn-menu'), menu = $('#menu');
    if (!btn || !menu) return;
    var focoAntes = null;

    function abrir() {
      focoAntes = document.activeElement;
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      btn.setAttribute('aria-label', 'Fechar menu');
      /* O `hidden` sai primeiro para a transição de opacidade ter o que animar,
         e a classe entra no frame seguinte.

         O FOCO TEM DE IR AQUI DENTRO, depois da classe e de um reflow. O menu
         está `visibility: hidden` até a classe entrar, e um elemento invisível
         RECUSA foco — estava a focar-se um frame antes de ser possível, e o
         resultado era que o foco nunca entrava no menu. Em cadeia, a armadilha
         de foco nunca engatava e os elementos por trás do painel continuavam
         alcançáveis com o Tab. */
      requestAnimationFrame(function () {
        document.body.classList.add('menu-aberto');
        void menu.offsetHeight;
        var primeiro = $('.menu__link', menu);
        if (primeiro) primeiro.focus({ preventScroll: true });
      });
    }
    function fechar() {
      document.body.classList.remove('menu-aberto');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'Abrir menu');
      setTimeout(function () { if (!document.body.classList.contains('menu-aberto')) menu.hidden = true; }, 220);
      if (focoAntes && document.contains(focoAntes)) focoAntes.focus({ preventScroll: true });
    }
    /* O estado lê-se do `aria-expanded`, que o abrir() e o fechar() escrevem de
       forma síncrona — e não da classe `menu-aberto`, que só entra dentro de um
       requestAnimationFrame. Com a classe, dois cliques no mesmo frame liam
       "fechado" nas duas vezes e o menu voltava a abrir em vez de fechar. */
    var aberto = function () { return btn.getAttribute('aria-expanded') === 'true'; };
    btn.addEventListener('click', function () { aberto() ? fechar() : abrir(); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) fechar(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && aberto()) fechar();
    });
    /* Prende o foco dentro do menu enquanto está aberto. */
    menu.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var focaveis = $$('a[href], button:not([disabled])', menu).filter(function (el) { return el.offsetParent !== null; });
      if (!focaveis.length) return;
      var primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    });

    /* Acima dos 1180 px o menu passa a `display:none` e o hambúrguer desaparece.
       Se a janela crescesse com o menu aberto, ficava o scroll da página trancado
       sem nada visível para o soltar. O bloqueio em si é CSS, dentro da media
       query do telemóvel, para se libertar sozinho sem depender de nenhum evento
       — medi que o `change` do matchMedia não chega a disparar em todos os casos.
       Isto aqui é só para repor o estado do botão. */
    var movel = window.matchMedia('(max-width: 1180px)');
    var aoMudar = function () { if (!movel.matches && aberto()) fechar(); };
    movel.addEventListener ? movel.addEventListener('change', aoMudar) : movel.addListener(aoMudar);
  })();

  /* ------------------------------------- carrossel das viaturas em destaque */
  /* Avança sozinho, a pedido do cliente. O deslizar, o encaixe e o arrasto são
     nativos do contentor de scroll; o JavaScript só faz as setas e o relógio.

     PÁRA em tudo o que indica que alguém está a olhar ou a mexer: rato em cima,
     foco de teclado dentro, toque, e quando o separador não está visível. Sem
     isso o cartão fugia debaixo do rato antes de se conseguir carregar nele.

     Fica registado que movimento automático com mais de cinco segundos, sem um
     controlo visível para o parar, não cumpre o critério 2.2.2 da WCAG. O
     `prefers-reduced-motion` é respeitado: quem o tem activo não vê o automático.

     As setas desaparecem quando a pista cabe toda no ecrã, e desactivam-se nas
     pontas, para não haver botões que não fazem nada. */
  (function () {
    var pista = $('#vitrine-pista'), caixa = $('#vitrine-setas');
    if (!pista) return;
    var itens = $$('.vit-item', pista);
    if (!caixa || itens.length < 2) return;

    function passo() {
      var r = itens[0].getBoundingClientRect();
      var gap = parseFloat(getComputedStyle(pista).columnGap) || 0;
      return r.width + gap;
    }
    function limite() { return pista.scrollWidth - pista.clientWidth; }

    /* ---- pontos de posição, um por viatura */
    /* Um por cartão e não um por «página»: o número de cartões visíveis muda com
       a largura, e contas de paginação teriam de ser refeitas a cada resize —
       mais uma coisa para desalinhar. Assim o ponto N leva ao cartão N, e o
       próprio browser trava o scroll no fim quando já não há para onde ir.

       Consequência dessa travagem: perto do fim, vários cartões dão a mesma
       posição de scroll. Por isso, quando a pista está no fim, o ponto activo é
       sempre o último — senão ficava aceso um do meio com a pista encostada. */
    var pontos = [];
    var caixaPontos = document.getElementById('vitrine-pontos');
    if (caixaPontos) {
      itens.forEach(function (item, i) {
        var nome = $('.vit-cartao__nome', item);
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'vitrine__ponto';
        b.setAttribute('aria-label', 'Ver viatura ' + (i + 1) +
          (nome ? ': ' + nome.textContent.trim() : ''));
        b.addEventListener('click', function () {
          parar();
          pista.scrollTo({ left: i * passo(), behavior: 'smooth' });
        });
        caixaPontos.appendChild(b);
        pontos.push(b);
      });
    }

    function marcarPonto() {
      if (!pontos.length) return;
      var max = limite();
      var i = (pista.scrollLeft >= max - 2)
        ? pontos.length - 1
        : Math.round(pista.scrollLeft / passo());
      if (i < 0) i = 0;
      if (i > pontos.length - 1) i = pontos.length - 1;
      pontos.forEach(function (b, n) {
        if (n === i) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
    }

    function avaliar() {
      var max = limite();
      /* Uma folga de 2 px porque o scrollLeft e a largura são fraccionários e
         raramente batem exactamente no fim. */
      caixa.hidden = max <= 2;
      if (caixaPontos) caixaPontos.hidden = max <= 2;
      var botoes = $$('.vitrine__seta', caixa);
      botoes[0].disabled = pista.scrollLeft <= 2;
      botoes[1].disabled = pista.scrollLeft >= max - 2;
      marcarPonto();
    }

    $$('.vitrine__seta', caixa).forEach(function (b) {
      b.addEventListener('click', function () {
        pista.scrollBy({ left: +b.dataset.passo * passo(), behavior: 'smooth' });
      });
    });
    /* Trava por tempo e não por requestAnimationFrame. Com o rAF, uma bandeira
       posta a `true` e nunca limpa — o que acontece se o separador passar para
       segundo plano a meio de um scroll, porque aí o rAF não corre — deixava as
       setas sem actualizar para sempre. Um limiar de tempo não pode encravar.

       Mas uma trava só à entrada deixa cair o ÚLTIMO evento da passagem, e é
       precisamente esse que diz onde a pista ficou: com o encaixe a assentar
       depois do dedo sair, as setas e o ponto aceso ficavam a apontar para a
       posição anterior até alguém voltar a mexer. Daí a chamada de cauda. Um
       `setTimeout` não pode encravar como a bandeira do rAF podia. */
    var ultima = 0, cauda = null;
    var agoraMs = function () {
      return (window.performance && performance.now) ? performance.now() : +new Date();
    };
    pista.addEventListener('scroll', function () {
      var agora = agoraMs();
      if (agora - ultima < 80) {
        clearTimeout(cauda);
        cauda = setTimeout(function () { ultima = agoraMs(); avaliar(); }, 90);
        return;
      }
      ultima = agora;
      avaliar();
    }, { passive: true });
    window.addEventListener('resize', avaliar, { passive: true });
    avaliar();

    /* ---- o automático */
    var lento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var relogio = null;

    function andar() {
      var max = limite();
      if (max <= 2) return;
      /* Chegado ao fim volta ao princípio, senão o automático encravava lá. */
      if (pista.scrollLeft >= max - 2) pista.scrollTo({ left: 0, behavior: 'smooth' });
      else pista.scrollBy({ left: passo(), behavior: 'smooth' });
    }
    function comecar() {
      if (lento || relogio || document.hidden || limite() <= 2) return;
      relogio = setInterval(andar, 4500);
    }
    function parar() { if (relogio) { clearInterval(relogio); relogio = null; } }

    ['mouseenter', 'focusin', 'pointerdown'].forEach(function (ev) {
      pista.addEventListener(ev, parar, { passive: true });
    });
    caixa.addEventListener('mouseenter', parar, { passive: true });
    pista.addEventListener('mouseleave', comecar);
    /* No telemóvel não há `mouseleave`: sem isto o automático morria ao primeiro
       toque e nunca mais voltava. Retoma três segundos depois de largar, tempo
       suficiente para quem está a arrastar não ser interrompido. */
    var retomar = null;
    pista.addEventListener('pointerup', function () {
      clearTimeout(retomar);
      retomar = setTimeout(comecar, 3000);
    }, { passive: true });
    /* Uma seta clicada é intenção de navegar à mão: pára e deixa estar. */
    $$('.vitrine__seta', caixa).forEach(function (b) { b.addEventListener('click', parar); });
    document.addEventListener('visibilitychange', function () {
      document.hidden ? parar() : comecar();
    });
    comecar();
  })();

  /* --------------------------------------------- faixa das marcas */
  /* Anda sozinha empurrando o `scrollLeft`, e NÃO com uma animação de
     `transform`. A razão é um defeito reportado duas vezes — carregar no
     logótipo de uma marca não fazia nada: com o `transform` conduzido pelo
     compositor, o teste de acerto do ponteiro usa a última posição conhecida na
     thread principal e o clique cai ao lado. A rolar, a posição é sempre a
     verdadeira.

     O laço é sem costura porque a pista leva duas filas iguais: quando o scroll
     passa a largura de uma, recua-se essa largura de uma vez. Como as duas
     filas são idênticas, no ecrã não se vê salto nenhum.

     No telemóvel não anda: só se arrasta com o dedo. */
  (function () {
    var fita = $('#fita-marcas');
    if (!fita) return;
    var filas = $$('.fita__fila', fita);
    var lento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var tactil = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

    /* O teclado continua a alcançar os 12 cartões reais: agora basta trazê-los
       à vista, sem os truques de reiniciar a animação que aqui estavam. */
    fita.addEventListener('focusin', function (e) {
      var cartao = e.target.closest ? e.target.closest('.marca-cartao') : null;
      if (cartao && cartao.scrollIntoView) cartao.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });

    /* O ecrã táctil deixou de ser motivo para não andar. Andava só no
       computador porque num telemóvel não há rato para a parar e uma fila em
       movimento é uma fila em que se falha o alvo; a resposta certa não era
       desligá-la, era o toque travá-la — que é o que acontece mais abaixo, no
       `pointerdown`. Quem pedir menos movimento no sistema continua sem ela. */
    if (lento || filas.length < 2) return;

    var VELOCIDADE = 0.55;               // px por frame, ~33 px/s a 60 Hz
    var parado = false, quadro = null, pos = 0;

    function largura1() { return filas[0].getBoundingClientRect().width; }

    function andar() {
      quadro = requestAnimationFrame(andar);
      /* Enquanto está parada — ou o dedo a arrasta — a posição verdadeira é a do
         scroll; é daí que se retoma. */
      if (parado || document.hidden) { pos = fita.scrollLeft; return; }
      var meia = largura1();
      /* A posição é acumulada NUMA VARIÁVEL e só depois atribuída. Somar 0,55 ao
         `scrollLeft` directamente arrisca-se a não fazer nada: o browser guarda
         o scroll arredondado ao pixel do ecrã, e meio pixel por frame podia ser
         engolido a cada frame — a faixa ficava parada sem razão aparente. */
      pos += VELOCIDADE;
      /* Recuar uma fila inteira ao passar dela. As duas filas são iguais, por
         isso no ecrã não se vê salto nenhum. */
      if (meia > 0 && pos >= meia) pos -= meia;
      fita.scrollLeft = pos;
    }

    var parar = function () { parado = true; };
    var seguir = function () { parado = false; };
    ['mouseenter', 'focusin', 'pointerdown'].forEach(function (ev) {
      fita.addEventListener(ev, parar, { passive: true });
    });
    fita.addEventListener('mouseleave', seguir);

    /* Levantar o dedo não quer dizer que a faixa parou.
       -----------------------------------------------------------------------
       No telemóvel, um arrasto deixa a zona a correr por inércia durante um
       par de segundos depois do `pointerup`. Retomar a meio disso põe duas
       coisas a mandar no mesmo `scrollLeft` ao mesmo tempo, e o que se vê é a
       faixa a tremer ou a travar a fundo.

       Por isso não se conta o tempo desde que o dedo saiu: espera-se que o
       scroll esteja QUIETO. Enquanto houver movimento, adia-se. */
    var ultimoMovimento = 0;
    fita.addEventListener('scroll', function () {
      if (parado) ultimoMovimento = Date.now();
    }, { passive: true });

    var retomar = null;
    var tentarSeguir = function () {
      clearTimeout(retomar);
      retomar = setTimeout(function () {
        /* Ainda a deslizar por inércia: volta a tentar daqui a pouco. */
        if (Date.now() - ultimoMovimento < 500) return tentarSeguir();
        /* Com o dedo em cima de um cartão, ou com o teclado lá dentro, fica
           parada — quem está a escolher não quer o alvo a fugir. */
        if (fita.contains(document.activeElement)) return;
        if (window.matchMedia('(hover: hover)').matches && fita.matches(':hover')) return;
        seguir();
      }, 900);
    };
    ['pointerup', 'pointercancel', 'focusout'].forEach(function (ev) {
      fita.addEventListener(ev, tentarSeguir, { passive: true });
    });
    quadro = requestAnimationFrame(andar);
  })();


  /* ----------------------------------------------------------- filtros */
  (function () {
    var forma = $('#filtros'), grelha = $('#grelha');
    if (!forma || !grelha) return;
    var cartoes = $$('.cartao', grelha);
    var contagem = $('#contagem'), vazio = $('#vazio');

    function valores() {
      var v = {};
      $$('select, input', forma).forEach(function (c) { if (c.name) v[c.name] = c.value.trim(); });
      return v;
    }

    function aplicar(guardarNoUrl) {
      var f = valores(), n = 0;
      var termo = (f.q || '').toLowerCase();

      cartoes.forEach(function (c) {
        var d = c.dataset;
        var ok =
          (!f.tipo || d.tipo === f.tipo) &&
          (!f.marca || d.marca === f.marca) &&
          (!f.combustivel || d.combustivel === f.combustivel) &&
          (!f.caixa || d.caixa === f.caixa) &&
          (!f.precoMax || (d.preco && +d.preco <= +f.precoMax)) &&
          (!f.anoMin || (d.ano && +d.ano >= +f.anoMin)) &&
          (!termo || d.procura.indexOf(termo) !== -1);
        c.hidden = !ok;
        if (ok) n++;
      });

      /* Ordenação: mexe-se na ordem do flex/grid com `order`, sem tocar no DOM.
         Assim o HTML de origem — que é o que o Google lê — nunca muda. */
      var visiveis = cartoes.filter(function (c) { return !c.hidden; });
      var chave = { 'preco-asc': ['preco', 1], 'preco-desc': ['preco', -1], 'km-asc': ['km', 1] }[f.ordem];
      if (chave) {
        visiveis.slice().sort(function (a, b) {
          var x = +a.dataset[chave[0]] || Infinity, y = +b.dataset[chave[0]] || Infinity;
          return (x - y) * chave[1];
        }).forEach(function (c, i) { c.style.order = i; });
      } else {
        cartoes.forEach(function (c) { c.style.order = ''; });
      }

      contagem.innerHTML = '<b>' + n + '</b> ' + (n === 1 ? 'viatura' : 'viaturas');
      if (vazio) vazio.hidden = n !== 0;

      if (guardarNoUrl) {
        var p = new URLSearchParams();
        Object.keys(f).forEach(function (k) { if (f[k] && k !== 'ordem') p.set(k, f[k]); });
        if (f.ordem && f.ordem !== 'recentes') p.set('ordem', f.ordem);
        var novo = location.pathname + (p.toString() ? '?' + p : '');
        history.replaceState(null, '', novo);
      }
    }

    /* Estado inicial vindo do URL — é o que faz um link filtrado funcionar
       quando o vendedor o cola no WhatsApp. */
    var url = new URLSearchParams(location.search);
    $$('select, input', forma).forEach(function (c) {
      if (c.name && url.has(c.name)) c.value = url.get(c.name);
    });

    /* Os DOIS eventos, e não só o `input`. Num <select>, o Safari e o iOS
       disparam apenas `change` — logo, escolher uma marca no iPhone mudava o
       valor e não filtrava nada. Medido: com só `change` ficavam as 14 viaturas
       à vista; com `input` filtrava para 2. O `aplicar()` é idempotente, por
       isso correr duas vezes no Chrome, que dispara ambos, não faz diferença. */
    ['input', 'change'].forEach(function (ev) {
      forma.addEventListener(ev, function () { aplicar(true); });
    });
    forma.addEventListener('submit', function (e) { e.preventDefault(); });
    var limpar = $('#btn-limpar');
    if (limpar) limpar.addEventListener('click', function () {
      $$('select, input', forma).forEach(function (c) { c.value = ''; });
      var ordem = $('#f-ordem'); if (ordem) ordem.value = 'recentes';
      aplicar(true);
    });

    /* filtros em painel no telemóvel */
    var abrirF = $('#btn-filtros'), verF = $('#btn-ver'), fechoF = $('.filtros__fechar');
    if (abrirF) {
      abrirF.addEventListener('click', function () {
        forma.classList.add('aberto');
        if (fechoF) fechoF.style.display = '';
        document.body.style.overflow = 'hidden';
      });
    }
    if (verF) {
      verF.addEventListener('click', function () {
        forma.classList.remove('aberto');
        if (fechoF) fechoF.style.display = 'none';
        document.body.style.overflow = '';
      });
    }

    aplicar(false);
  })();

  /* ---------------------------------------------------------- galeria */
  (function () {
    var dados = $('#fotos-json');
    if (!dados) return;
    var fotos = JSON.parse(dados.textContent);
    if (!fotos.length) return;

    var principal = $('#foto-principal'), contador = $('#foto-n');
    var tiras = $$('.tira'), i = 0;

    function mostrar(n) {
      i = (n + fotos.length) % fotos.length;
      principal.src = fotos[i].src;
      principal.srcset = fotos[i].srcset;
      if (contador) contador.textContent = i + 1;
      tiras.forEach(function (t, k) { t.setAttribute('aria-current', String(k === i)); });
      var activa = tiras[i];
      if (activa && activa.scrollIntoView) activa.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (lbAberta()) actualizarLb();
    }

    tiras.forEach(function (t) { t.addEventListener('click', function () { mostrar(+t.dataset.i); }); });
    $$('.galeria__nav').forEach(function (b) {
      b.addEventListener('click', function () { mostrar(i + (+b.dataset.passo)); });
    });

    /* --- lightbox --- */
    var lb = $('#lightbox'), lbImg = $('#lb-img'), lbN = $('#lb-n');
    function lbAberta() { return lb && lb.open; }
    function actualizarLb() {
      lbImg.src = fotos[i].src;
      lbImg.srcset = fotos[i].srcset;
      lbImg.alt = principal.alt + ' — fotografia ' + (i + 1);
      if (lbN) lbN.textContent = i + 1;
    }
    if (lb) {
      principal.addEventListener('click', function () { actualizarLb(); lb.showModal(); });
      var x = $('#lb-x'); if (x) x.addEventListener('click', function () { lb.close(); });
      $$('.lightbox__nav').forEach(function (b) {
        b.addEventListener('click', function (e) { e.stopPropagation(); mostrar(i + (+b.dataset.passo)); });
      });
      lb.addEventListener('click', function (e) { if (e.target === lb || e.target.classList.contains('lightbox__corpo')) lb.close(); });
    }

    document.addEventListener('keydown', function (e) {
      if (!lbAberta()) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); mostrar(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); mostrar(i - 1); }
    });

    /* arrastar com o dedo */
    var x0 = null;
    var alvo = $('.galeria__principal');
    if (alvo) {
      alvo.addEventListener('touchstart', function (e) { x0 = e.changedTouches[0].clientX; }, { passive: true });
      alvo.addEventListener('touchend', function (e) {
        if (x0 === null) return;
        var d = e.changedTouches[0].clientX - x0;
        if (Math.abs(d) > 45) mostrar(i + (d < 0 ? 1 : -1));
        x0 = null;
      }, { passive: true });
    }
  })();


  /* ------------------------------------- pesquisa rápida: fechar no telemóvel */
  /* O HTML manda-o ABERTO de propósito: sem JavaScript o painel fica como
     sempre esteve, e nenhum utilizador perde a pesquisa. Isto fecha-o num ecrã
     estreito, onde os quatro campos empilhados comiam meio ecrã.

     TEM de acompanhar o tamanho da janela, e a primeira versão não acompanhava.
     Julguei que o estado que sobrava ao alargar era «aberto», que não faz mal
     nenhum; o que sobrava era «fechado» — e acima dos 620 px o resumo está em
     `display: none`, portanto ficava um painel vazio de 34 px sem nada em que
     carregar. Visto no ecrã, a 1265 px.

     Só age quando o limiar é CRUZADO, para não desfazer a escolha de quem abriu
     o painel e depois arrastou a janela uns pixéis. E lê o `matches` dentro do
     resize em vez de escutar o evento `change` do matchMedia, que já se mediu
     neste projecto não ser de fiar. */
  (function () {
    var caixa = $('#procura-rapida'), btn = $('#procura-alternar');
    if (!caixa || !btn) return;

    function definir(fechado) {
      caixa.classList.toggle('fechado', fechado);
      btn.setAttribute('aria-expanded', fechado ? 'false' : 'true');
    }
    /* Fecha à chegada num ecrã estreito. Se este JS não correr, não há classe e
       o painel fica aberto — sem perder nada. */
    definir(window.matchMedia('(max-width: 620px)').matches);
    btn.addEventListener('click', function () {
      definir(!caixa.classList.contains('fechado'));
    });
  })();

  /* ------------------------------------------------- horário: marcar hoje */
  /* O texto dos dias é escrito à mão no backoffice, por isso não se confia em
     formato nenhum: se a linha não casar com nada de conhecido, não se marca
     nada. Errar a marcação seria pior do que não marcar — manda alguém ao
     stand num dia em que está fechado. */
  (function () {
    /* Por classe e não por id: o mesmo horário aparece na página inicial e nos
       contactos, e um id só marcaria um deles. */
    var listas = $$('.horario--visita');
    if (!listas.length) return;
    var hoje = new Date().getDay();               // 0 = domingo
    var nomes = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
    /* `̀-ͯ` escrito em escapes e não com os acentos à solta: marcas
       combinatórias soltas num ficheiro são invisíveis no editor e já me
       partiram um regex neste projecto. */
    var semAcento = function (s) {
      return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    };
    $$('.horario--visita li').forEach(function (li) {
      var t = semAcento(li.getAttribute('data-dias') || '');
      var casa = false;
      var intervalo = t.match(/(domingo|segunda|terca|quarta|quinta|sexta|sabado)[a-z\s-]*\sa\s(domingo|segunda|terca|quarta|quinta|sexta|sabado)/);
      if (intervalo) {
        var de = nomes.indexOf(intervalo[1]), ate = nomes.indexOf(intervalo[2]);
        if (de < 0 || ate < 0) return;
        /* A semana portuguesa começa na segunda; o getDay() começa no domingo.
           Percorre-se de `de` até `ate` dando a volta, o que cobre tanto
           «segunda a sexta» como «sexta a segunda». */
        for (var i = de; ; i = (i + 1) % 7) { if (i === hoje) casa = true; if (i === ate) break; }
      } else if (t.indexOf(nomes[hoje]) !== -1) {
        casa = true;
      }
      if (casa) { li.classList.add('hoje'); li.setAttribute('aria-current', 'date'); }
    });
  })();

  /* --------------------------------------------------- voltar ao topo */
  /* Aparece depois de um ecrã de descida e desaparece perto do topo, com uma
     folga entre os dois limiares para não piscar a cada roçar da roda — a mesma
     histerese do cabeçalho que encolhe. */
  (function () {
    var btn = $('#subir');
    if (!btn) return;
    var lento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var dentro = false;
    function avaliar() {
      var y = window.scrollY || document.documentElement.scrollTop;
      if (!dentro && y > window.innerHeight) { dentro = true; btn.classList.add('subir--dentro'); }
      else if (dentro && y < window.innerHeight * 0.5) { dentro = false; btn.classList.remove('subir--dentro'); }
    }
    window.addEventListener('scroll', avaliar, { passive: true });
    window.addEventListener('resize', avaliar, { passive: true });
    avaliar();
    btn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: lento ? 'auto' : 'smooth' });
      /* O foco tem de voltar ao princípio do documento: sem isto, quem navega
         por teclado carregava no botão, a página subia e o Tab seguinte
         continuava lá em baixo, de onde tinha vindo. */
      var alvo = $('#principal') || document.body;
      alvo.setAttribute('tabindex', '-1');
      alvo.focus({ preventScroll: true });
    });
  })();

  /* ------------------------------------------------------ fim do rodapé */
  /* O que está fixo em baixo sai de cena quando chega o rodapé, em vez de a
     página ganhar espaço vazio por baixo dele: a barra de ligar e do WhatsApp
     das viaturas (no telemóvel) logo que o rodapé, que tem os mesmos
     contactos, lhe chega; a de cookies e o botão de subir quando a última
     linha (as ligações legais e o Livro de Reclamações) lhes passa por baixo.
     Voltam ao subir. */
  function fimDoRodape() {
    var rodape = $('.rodape'), ultima = $('.rodape__legal'), alto = window.innerHeight;
    if (!rodape || !ultima) return;
    var r = ultima.getBoundingClientRect();
    var contacto = $('.barra-contacto');
    if (contacto) contacto.classList.toggle('no-fim', rodape.getBoundingClientRect().top < contacto.getBoundingClientRect().top);
    [$('#cc-barra'), $('#subir')].forEach(function (el) {
      if (!el || el.hidden) return;
      // e ficam fora até ao fim da página: por baixo dessa linha só há a faixa da R-Digital
      var q = el.getBoundingClientRect();
      el.classList.toggle('no-fim', r.top < alto && r.left < q.right && r.right > q.left);
    });
  }
  window.addEventListener('scroll', fimDoRodape, { passive: true });
  window.addEventListener('resize', fimDoRodape);
  if ('ResizeObserver' in window) new ResizeObserver(fimDoRodape).observe(document.body);
  fimDoRodape();

  /* ------------------------------------------------------- consentimento */
  /* Este site não instala cookies. A única coisa que vem de fora é o mapa do
     Google, e é isso que esta escolha guarda. Aparece uma vez; a resposta fica
     no localStorage, não num cookie — seria irónico. */
  var CHAVE_MAPA = 'lr:mapa';
  function mapaAutorizado() {
    try { return localStorage.getItem(CHAVE_MAPA) === 'sim'; } catch (e) { return false; }
  }
  (function () {
    var barra = $('#cc-barra');
    if (!barra) return;

    var respondido;
    try { respondido = localStorage.getItem(CHAVE_MAPA) !== null; } catch (e) { respondido = true; }

    var lento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var aEsconder = null;

    function mostrarBarra() {
      clearTimeout(aEsconder);
      barra.hidden = false;
      document.body.classList.add('cc-visivel');
      /* No fim da página, a barra não pode tapar o Livro de Reclamações: sai de
         cena quando a última linha do rodapé chega até ela (fimDoRodape). */
      fimDoRodape();
      /* O `hidden` sai primeiro e a classe só depois de um reflow: posta no
         mesmo quadro, o browser não vê estado nenhum de onde animar e a barra
         aparece de repente. É a mesma lição do menu de ecrã inteiro. */
      requestAnimationFrame(function () {
        void barra.offsetHeight;
        barra.classList.add('cc-barra--dentro');
      });
    }
    function esconderBarra() {
      barra.classList.remove('cc-barra--dentro');
      document.body.classList.remove('cc-visivel');
      /* `setTimeout` e não `transitionend`: se a transição não chegar a correr
         — separador em segundo plano — o evento nunca vinha e a barra ficava
         presa a apanhar cliques. */
      aEsconder = setTimeout(function () { barra.hidden = true; }, lento ? 0 : 320);
    }

    function guardar(v) {
      try { localStorage.setItem(CHAVE_MAPA, v); } catch (e) { }
      esconderBarra();
      if (v === 'sim') carregarMapa(); else descarregarMapa();
    }

    $('#cc-aceitar').addEventListener('click', function () { guardar('sim'); });
    $('#cc-recusar').addEventListener('click', function () { guardar('nao'); });

    /* «Preferências», no rodapé, faz reaparecer esta barra. Não há segundo
       ecrã: a decisão é a mesma e os botões são os mesmos. */
    $$('[data-cc-abrir]').forEach(function (b) {
      b.addEventListener('click', mostrarBarra);
    });

    /* Espera o primeiro pintar, para a barra não competir com o conteúdo a
       aparecer. Não tranca nada, por isso não há pressa nenhuma. */
    if (!respondido) setTimeout(mostrarBarra, 700);
  })();

  /* ------------------------------------------------------------- mapa */
  /* O aviso é GUARDADO em vez de deitado fora: quem desligar o mapa nas
     preferências, depois de o ter aceite, tem de voltar a ver o botão em vez de
     um buraco. Sem isto, desligar não desligava nada até recarregar a página. */
  var avisoMapa = null;
  /* O botão «Deixar de carregar o mapa» só aparece com o mapa carregado. */
  function mostrarRetirar(sim) {
    var b = $('#btn-mapa-retirar');
    if (b) b.hidden = !sim;
  }
  function carregarMapa() {
    var caixa = $('#mapa');
    if (!caixa || caixa.querySelector('iframe')) return;
    var f = document.createElement('iframe');
    f.src = caixa.dataset.mapa;
    f.title = 'Mapa com a localização do stand LR Motors';
    f.loading = 'lazy';
    f.referrerPolicy = 'no-referrer-when-downgrade';
    f.allowFullscreen = true;
    var aviso = $('#mapa-consentimento');
    if (aviso) { avisoMapa = aviso; aviso.remove(); }
    caixa.appendChild(f);
    mostrarRetirar(true);
  }
  function descarregarMapa() {
    var caixa = $('#mapa');
    if (!caixa) return;
    var f = caixa.querySelector('iframe');
    if (f) f.remove();
    if (avisoMapa && !$('#mapa-consentimento')) caixa.appendChild(avisoMapa);
    mostrarRetirar(false);
  }
  (function () {
    var btn = $('#btn-mapa');
    if (btn) btn.addEventListener('click', function () {
      try { localStorage.setItem(CHAVE_MAPA, 'sim'); } catch (e) { }
      carregarMapa();
    });
    /* Retirar a autorização: o mesmo que «Recusar» no aviso — guarda «não» e
       tira o iframe na hora (RGPD, art. 7.º, n.º 3: retirar é tão fácil como dar). */
    var retirar = $('#btn-mapa-retirar');
    if (retirar) retirar.addEventListener('click', function () {
      try { localStorage.setItem(CHAVE_MAPA, 'nao'); } catch (e) { }
      descarregarMapa();
      var consentimento = $('#btn-mapa');
      if (consentimento) consentimento.focus();
    });
    if (mapaAutorizado()) carregarMapa();
  })();

  /* Uma promoção acabada sai sozinha no dia a seguir ao fim, mesmo que o site
     não volte a ser publicado (o gerador escreve a data em data-promo-fim). */
  (function () {
    var hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    document.querySelectorAll('[data-promo-fim]').forEach(function (el) {
      var p = String(el.getAttribute('data-promo-fim')).split('-');
      if (p.length === 3 && hoje > new Date(+p[0], +p[1] - 1, +p[2])) el.remove();
    });
  })();



})();

/* ——— assinatura-r-digital 1.3.1: vem de ~/Websites/_ferramentas/assinatura-r-digital; atualiza-se com o instalar.mjs de lá ——— */
/* No iPhone, por trás da barra do Safari via-se a cor da página, e a faixa parecia cortada. O Safari pinta essa zona com a cor do que estiver fixo no
   fundo do ecrã, mas não a lê enquanto a página ressalta no fim: por isso a cor entra mal o rodapé lá chega, numa tira de 12 px, e já está certa quando
   a faixa aparece. Por baixo da faixa vai mais um bocado da mesma cor, que só se vê no ressalto. Noutros programas do iPhone, sem essa zona, a tira só
   entra quando a faixa a tapa. O fundo da página não se muda, porque o Safari usa-o também na faixa da hora. Num rodapé em cartão não faz nada.
   Em todos os aparelhos, o <html> tem a classe assinatura-rd-rodape enquanto o rodapé está no ecrã, e assinatura-rd-vista enquanto está a faixa: com a
   primeira sai a barra de compra, com a segunda desviam-se os botões. O ponto e vírgula do princípio separa-o do que o site tiver antes. */
;(function () {
  var html = document.documentElement, faixa = document.querySelector('.assinatura-rd'), rodape, cedo, tira, cauda, fechada = false, posta = false, pressa = 0, toques, dedo, onde = 0, quando = 0, impulso = 0, largou = 0, calma;
  if (!faixa || !window.IntersectionObserver) return;
  rodape = faixa.closest('footer') || faixa;
  function diz(quem, classe) { new IntersectionObserver(function (es) { html.classList.toggle(classe, es[es.length - 1].isIntersecting); }).observe(quem); }
  diz(rodape, 'assinatura-rd-rodape'); diz(faixa, 'assinatura-rd-vista');
  if (!window.CSS || !CSS.supports('-webkit-touch-callout', 'none')) return;
  cedo = /iPhone.+Version\/(2[6-9]|[3-9]\d)\./.test(navigator.userAgent); // o Safari com a barra por cima da página: desde o iOS 26
  // a cor da faixa tal como se vê: o véu dela por cima do que tiver atrás
  function cor() {
    var soma = [0, 0, 0], falta = 1, e, c, n, k, i;
    for (e = faixa; falta > .001; e = e && e.parentElement) {
      c = e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)';
      n = (c.match(/[\d.]+(?:e-?\d+)?/g) || []).map(Number); k = /^rgb/.test(c) ? 1 : /^color\(srgb /.test(c) ? 255 : 0;
      if (!k || n.length < 3) return '';
      if (n.length < 4) n[3] = 1;
      for (i = 0; i < 3; i++) soma[i] += n[i] * k * n[3] * falta;
      falta *= 1 - n[3];
    }
    return 'rgb(' + soma.map(Math.round).join(', ') + ')';
  }
  // entra na página e sai dela (display), e não só da vista: o Safari só torna a ler quando uma peça fixa entra ou sai
  function por(c) { tira.style.backgroundColor = c; tira.style.display = c ? 'block' : 'none'; }
  function ver() {
    // a faixa tem de fechar a página, de lado a lado. No Safari a tira entra já com 48 px de rodapé: com menos, via-se por baixo dos cantos redondos
    var f = faixa.getBoundingClientRect(), chao = rodape.getBoundingClientRect().top, c,
      fecha = f.bottom + scrollY >= html.scrollHeight - 1 && f.width >= html.clientWidth - 1,
      quer = fecha && (posta && pressa > 0 || (cedo ? chao - pressa * 120 : f.top) <= innerHeight - (cedo ? 48 : 12) + .5); // depois de entrar, fica enquanto a página descer: há notícias mal medidas, e a cor piscava
    if (fecha === fechada && quer === posta) return;
    c = fecha ? cor() : '';
    cauda.style.color = c; cauda.style.display = c ? 'block' : 'none'; // a cauda está sempre posta: a meio de um impulso, o Safari já não a mostrava a tempo
    if (quer !== posta) {
      html.classList.toggle('assinatura-rd-rodape', quer || chao < innerHeight); // já, e não quando o observador avisar: a barra de compra tem de largar o sítio antes de o Safari ler
      por(quer ? c : '');
    }
    fechada = fecha; posta = quer;
  }
  function peca(nome) { var e = document.createElement('i'); e.className = 'assinatura-rd__' + nome; e.setAttribute('aria-hidden', 'true'); return faixa.appendChild(e); }
  tira = peca('tira'); cauda = peca('cauda'); por(''); cauda.style.display = 'none';
  new IntersectionObserver(ver, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] }).observe(rodape);
  addEventListener('resize', ver);
  // Enquanto encolhe a barra dele, o Safari só diz por onde vai a página de 100 em 100 ms. Num rodapé curto, com um impulso forte, a primeira notícia já
  // vinha do ressalto, tarde demais para ele ler. Por isso conta-se com a pressa do dedo, em px por ms: se o rodapé lá chega antes da notícia seguinte,
  // a cor entra já. Se afinal a página parar antes, sai. Logo depois de levantar o dedo vale a pressa dele: as primeiras notícias ainda vêm atrasadas
  function corre(v) { pressa = Math.max(0, Math.min(v, 12)); ver(); clearTimeout(calma); calma = setTimeout(function () { pressa = 0; if (!toques) dedo = false; ver(); }, 200); }
  addEventListener('scroll', function () {
    var t = performance.now(), v = (scrollY - onde) / Math.max(16, Math.min(t - quando, 100));
    onde = scrollY; quando = t;
    if (dedo && v) corre(t - largou < 200 ? Math.max(v, impulso) : v); else ver();
  }, { passive: true });
  if (cedo) ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (nome, i) {
    addEventListener(nome, function (e) {
      var a;
      if (i < 1) { toques = []; dedo = true; impulso = 0; }
      if (i < 2) { toques = (toques || []).concat([[e.timeStamp, e.touches[0].screenY]]).slice(-4); return; }
      a = toques; toques = null; largou = performance.now();
      if (i < 3 && a && a[1]) impulso = (a[0][1] - a[a.length - 1][1]) / Math.max(16, e.timeStamp - a[0][0]);
      dedo = impulso > .3; // um toque num link não é impulso: o salto que se segue é da própria página
      if (dedo) corre(impulso);
    }, { passive: true });
  });
  // acabou de sair o que estava fixo por cima (a barra de compra, o aviso dos cookies): a tira torna a entrar, para o Safari a ler
  addEventListener('transitionend', function (e) {
    if (posta && e.target.nodeType === 1 && getComputedStyle(e.target).position === 'fixed') { por(''); tira.getBoundingClientRect(); por(cor()); }
  });
})();
/* ——— fim da assinatura-r-digital ——— */
