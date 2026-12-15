#!/usr/bin/env bash
# O QUE A CLOUDFLARE PRECISA NA _site, além das páginas. Corre no CI, no passo «Preparar para a
# Cloudflare» do .github/workflows/publicar.yml. Uso: scripts/preparar-cloudflare.sh _site
#
# O site é servido por um Worker só de ficheiros (lr-motors-site), com html_handling «none»: as moradas
# servem-se tal como estão. O que o GitHub Pages resolvia sozinho passa a estar no _redirects, gerado
# a partir das páginas que EXISTEM (uma página nova entra sem ninguém se lembrar):
#   · a raiz e cada pasta com index.html: reescrita (200) para o index.html dela;
#   · a pasta sem barra (/viaturas): 301 para a pasta com barra (/viaturas/), como fazia o GitHub;
#   · cada página x.html (além dos index.html e do 404.html): /x serve-a (200), como fazia o GitHub.
# As regras do _redirects aplicam-se ANTES dos ficheiros: por isso nunca há uma regra genérica, que
# apanharia o robots.txt e o sitemap.xml. O 404 é o 404.html da raiz (not_found_handling «404-page»).
#
# O _headers: as fotografias NÃO levam o resumo do conteúdo no nome (scripts/otimizar-imagens.py escreve
# sempre o mesmo nome), por isso revalidam sempre, como a Cloudflare faz por omissão, tal como as páginas,
# o CSS e o JS. Só os dois cabeçalhos de segurança valem para tudo.
#
# O LIMITE: a Cloudflare lê no máximo 2000 regras estáticas no _redirects. Passar daí parava em silêncio
# as moradas a mais; por isso o passo falha antes, com a razão. Uma morada com espaços ou letras fora do
# ASCII também pára (a regra não a apanharia).
set -euo pipefail
SITE="${1:?uso: scripts/preparar-cloudflare.sh <pasta>}"
cd "$SITE"
test -f index.html || { echo "::error title=Publicação::Falta o index.html em ${SITE}."; exit 1; }
test -f 404.html   || { echo "::error title=Publicação::Falta o 404.html em ${SITE}."; exit 1; }
rm -f .nojekyll

PASTAS="$(find . -mindepth 2 -name index.html | sed 's|^\./||; s|/index\.html$||' | LC_ALL=C sort)"
PAGINAS="$(find . -name '*.html' ! -name index.html ! -path ./404.html | sed 's|^\./||; s|\.html$||' | LC_ALL=C sort)"
if printf '%s\n%s\n' "$PASTAS" "$PAGINAS" | grep -q '[^A-Za-z0-9._~/-]'; then
  echo "::error title=Publicação::Há moradas com espaços ou letras fora do ASCII; o _redirects não as apanha:"
  printf '%s\n%s\n' "$PASTAS" "$PAGINAS" | grep '[^A-Za-z0-9._~/-]'
  exit 1
fi
if [ -n "$PAGINAS" ] && [ -n "$PASTAS" ]; then
  DUAS="$(printf '%s\n' "$PAGINAS" | LC_ALL=C comm -12 - <(printf '%s\n' "$PASTAS"))"
  if [ -n "$DUAS" ]; then
    echo "::error title=Publicação::Há uma página x.html e uma pasta x/ com o mesmo nome: ${DUAS//$'\n'/ }"
    exit 1
  fi
fi

{
  echo "# Gerado por scripts/preparar-cloudflare.sh no CI — não editar à mão."
  echo "/ /index.html 200"
  printf '%s\n' "$PASTAS" | while read -r pasta; do
    [ -n "$pasta" ] || continue
    echo "/$pasta/ /$pasta/index.html 200"
    echo "/$pasta /$pasta/ 301"
  done
  printf '%s\n' "$PAGINAS" | while read -r pagina; do
    [ -n "$pagina" ] || continue
    echo "/$pagina /$pagina.html 200"
  done
} > _redirects
REGRAS="$(grep -c '^/' _redirects)"
if [ "$REGRAS" -gt 2000 ]; then
  echo "::error title=Publicação::O _redirects tem ${REGRAS} regras e a Cloudflare só lê 2000 (scripts/preparar-cloudflare.sh)."
  exit 1
fi

cat > _headers <<'H'
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
H

echo "_redirects: ${REGRAS} regras; _headers: $(grep -c '^/' _headers) regras"
