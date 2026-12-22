---
name: atelie-demo
description: Cria um demo de tela do Ateliê — um HTML que abre com dois cliques, com a tela de hoje e as opções lado a lado, no visual real do app, para o Márcio escolher olhando. Use antes de codar tela nova ou mudança visual, e sempre que o pedido for "faz um demo", "me mostra como ficaria", "quero ver as opções", "como ficaria essa tela", "compara os layouts", mesmo sem a palavra demo. Não use para lógica, só texto ou backend.
---

# Demo de tela

Quem decide o visual é o Márcio, olhando. Descrição em texto costuma ser
redecidida depois, em rodadas de conserto.

## Quando

- **Sim:** tela nova ou mudança visual (layout, navegação, espaçamento, cor, o
  que aparece ou some, escolha entre dois jeitos, interação nova) (D-077).
- **Não:** ajuste pequeno que segue um padrão que já existe, lógica, só texto,
  backend. Na dúvida, pergunte.

O demo não substitui o protótipo aprovado (D-041) nem a conferência da tela
pronta.

## Passos

1. **Leia** `docs/05-atelie.md`, a skill `atelie-web` e os componentes da tela de
   hoje, até o fim (os componentes dentro dos componentes).
2. **Confira o pedido no código.** Se o que o Márcio descreveu não bate com o que
   existe, diga isso antes de desenhar.
3. **Escreva `prototipo/<tema>/tela.js`** (formato abaixo). Primeiro "hoje",
   copiando a estrutura e as classes dos componentes; só depois as propostas,
   saindo da mesma função. Se a tela ainda não existe no app, "hoje" é o
   protótipo aprovado, e isso vai escrito no rótulo ou na entrega.
4. **Monte**, na raiz do repositório:
   `node .claude/skills/atelie-demo/scripts/montar.mjs <tema>`
5. **Compare "hoje" com o app rodando**, quando a tela já existe. Se o app local
   tiver dado real, compare só a estrutura: nada dele entra no demo.
6. **Capture e olhe** antes de mostrar: abra o `demo.html` no navegador interno e
   passe por cada opção, nas 3 paletas, no PC e no celular, com o painel aberto e
   recolhido. O estado fica no endereço, por exemplo
   `#paleta=verde&janela=celular&d1=B&ver=proposta&painel=fechado`. Olhe o console.
7. **Entregue:** caminho do arquivo, o que diverge do pedido (primeiro), o que
   você inventou ou decidiu sozinho, e a sua recomendação em cada decisão. O
   Márcio responde colando o que o botão "Copiar escolha" copiou.

## `tela.js`

```js
window.DEMO = {
  titulo: 'Botão de configuração',
  // Numeradas na ordem; as opções viram A, B, C. Ponha a recomendada como A.
  decisoes: [
    {
      titulo: 'Posição do botão',
      opcoes: [
        { nome: 'No topo', descricao: 'o que ganha e o que custa' },
        { nome: 'Embaixo', descricao: '…' },
      ],
    },
  ],
  // Opcional: estados da tela (cheia, vazia, erro, texto longo).
  cenarios: [
    { id: 'cheia', nome: 'Com dados' },
    { id: 'vazia', nome: 'Vazia' },
  ],
  // `escolhas` é null para "hoje", ou uma letra por decisão: ['A', 'B'].
  desenhar(escolhas, cenario) {
    return `<main class="p-4 text-text">…</main>`;
  },
};
```

O modelo (`modelo.html`) já traz a troca de paleta, as janelas de 1366×630 e
390×664, o painel flutuante e o botão de copiar.

## Regras

- **Só tokens semânticos** (`bg-surface`, `text-muted`…), nunca cor solta. Fonte
  e ornamento vêm da paleta.
- **Dados inventados**, no formato que a API devolve, com o pior caso (nome
  longo, lista cheia, zero). Nunca dado real: o repositório é público.
- Proposta não traz o que está fora do MVP e respeita os 3 cliques.
- O demo é uma imagem da tela: o que abre no clique (janela, menu) vira cenário
  ou decisão, desenhado já aberto.
- O Git guarda o `tela.js` e o `demo.html` do demo aprovado. Rascunho, apague.

## Tailwind 4

- O projeto não tem `tailwind.config`: os tokens estão em
  `apps/web/app/globals.css`. O `montar.mjs` compila esse arquivo com o Tailwind
  do `apps/web`; não copie CSS à mão.
- O Tailwind só gera a classe que aparece **escrita inteira** no `tela.js`.
  `'bg-' + cor` não gera nada: escreva `bg-accent` e `bg-ok` por extenso.
- Cor padrão do Tailwind (`red-500`) está apagada: classe assim não faz nada.
- Regra nova de CSS que a proposta precise vai num `<style>` no começo do HTML
  devolvido por `desenhar`; se for aprovada, entra no `globals.css`.

## Limites

- As fontes vêm do Google Fonts: sem internet, o navegador usa outra e a largura
  do texto muda.
- O navegador interno bloqueia a rede: nas capturas dele a fonte é outra. Para
  conferir largura de texto, abra o arquivo no navegador comum.
- Os quadros são reduzidos para caber; julgue o tamanho da letra numa janela
  grande ou pelo "Só a escolha".
- Zoom do Windows (125%, 150%) e teclado do celular não são simulados.
