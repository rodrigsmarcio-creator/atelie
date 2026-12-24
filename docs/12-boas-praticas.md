# 12 · Boas práticas

Só o que ainda não está no `CLAUDE.md`, nos outros docs ou nas skills. O que o
lint já cobra (`===`, promessa esquecida, acessibilidade; D-074) e o que já está
escrito em outro lugar não se repete aqui.

## Código

**Cada regra de negócio em um só lugar.** Decisão de estudo no `core`; garantia
do dado no banco; formato da entrada no Zod da borda. Tela e rota não recalculam:
mostram e repassam. Antes de escrever uma regra, procure se ela já existe.

**Banco**

- "Não existe" é `NOT EXISTS`, não `NOT IN`: um `NULL` na subconsulta faz o
  `NOT IN` não devolver nada.
- Intervalo de datas é `>= início` e `< fim`, nunca `BETWEEN`.
- Data gravada sempre no mesmo formato, o de `toISOString()`
  (`2026-12-22T19:00:00.000Z`). A comparação é de texto: formato misturado
  ordena errado.
- Mudança que depende do estado leva a condição na própria gravação (`UPDATE …
  WHERE id = ? AND status = ?`), e o código confere quantas linhas mudaram. Ler,
  decidir e gravar depois deixa uma brecha.

**Entrada e saída**

- Tudo que cresce tem limite: linhas, itens de uma lista, tamanho de texto e de
  arquivo, e não só a paginação.
- A entrada recusa campo desconhecido (`z.strictObject`).
- A resposta é montada com os campos escolhidos, um a um. Nunca devolva a linha
  do banco inteira: coluna nova vazaria sem ninguém ver.

**Chamada externa** (Google Agenda e afins)

- Um só prazo para todas (`AbortSignal.timeout`), definido em um lugar.
- Confira `response.ok` antes de ler o corpo: `fetch` não falha em 4xx nem 5xx.

**Erros**

- Classifique: culpa de quem chamou (4xx), do serviço externo (502 ou 504) ou bug
  nosso (500).
- O código do erro é estável (`tema_invalido`); quem chama decide por ele, não
  pela mensagem.
- Registre uma vez, na borda que responde. Quem só repassa não registra.

## Testes

- Veja o teste falhar antes de confiar nele.
- Nunca afrouxe, pule (`skip`, `only`) ou apague um teste para passar. Se o teste
  está errado, diga por quê antes de mudar.
- Tempo e aleatoriedade controlados em todos os pacotes, não só no `core`: passe
  o valor por parâmetro ou use os relógios falsos do Vitest.
- A suíte recusa rodar se `DATABASE_URL` apontar para banco que não é arquivo local
  (`packages/db/src/test-guard.ts`). Sem a variável, roda normalmente.

## Telas

- Enquanto salva, o botão fica travado. Se der erro, o que a pessoa digitou
  continua lá.
- Cada área da tela tem a própria barreira de erro (`error.tsx` do Next): uma
  parte quebrada não derruba o resto.
- Markdown vindo do banco é mostrado sem HTML cru, e link só `http` ou `https`.
- Dado da primeira carga vem do servidor quando possível: componente de servidor
  lê o banco sempre por `apps/web/lib/`, sem o app chamar a própria API.
  Componente de cliente nunca importa `db` e nenhuma tela chama o `core` para
  decidir (D-076).
- Sem `useMemo` e `useCallback` sem antes medir que há lentidão.
