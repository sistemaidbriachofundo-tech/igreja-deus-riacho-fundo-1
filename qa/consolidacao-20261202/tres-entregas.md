# Consolidação #362, #363 e #364

Base verificada: `c1654fefde3549b83ca506a03a38faa1ef315fdc`.
Isto não é aceite. `main`, HML, produção, alias e o Neon QA não foram alterados. Nenhum SQL foi executado no QA.

## O que entrou

| Entrega | SHA de origem | Commit nesta branch |
| --- | --- | --- |
| #362 Grupos | `48c1ee70939b071233033b47987edc3bde2c5332` | `ebc21d1e` |
| #363 Discipuladores | `69fdac1b47e85273a57f4fd14d920d3fb25d435b` | `862be8eb` |
| #364 Louvor legado | `6946f2040178aede302ce323e4e844123d75c10a` | `221dac3d` |

`ConnectionDesk.tsx` e o CSS ficaram com as duas mudanças: o texto de publicação do grupo e o acompanhamento com discipulador. `packages/shared/src/index.ts` exporta os grupos públicos e as funções novas do Louvor. Não há migração nem alteração de `schema.prisma` em relação a `c1654fef`. `seed.ts` da #363 só troca dois rótulos.

## Provas

| Verificação | Resultado |
| --- | --- |
| shared | 134 passaram |
| API Jest | 157 suítes passaram, 2 puladas; 1088 testes passaram, 5 pulados |
| web Vitest | 107 arquivos, 679 testes |
| Convidado pede participação | PASS. Não cria integrante. O catálogo não devolve o endereço. Cadastro inativo recebe “O cadastro precisa estar ativo na congregação.” e o pedido não é gravado de novo. |
| 6 grupos, 1 publicado sem o regex antigo | PASS em `friendship-groups.test.ts`. O grupo publicado permanece visível com telefone ausente. Texto não vira número. |
| 6 discipuladores e 7 acompanhados | PASS no Postgres descartável `idbrf_discipleship_isolated`, depois apagado. |
| 27 rascunhos e 189 vagas | PASS. Publicado e vaga ocupada permanecem. A repetição não regrava. Publicar janeiro não reabre a vaga publicada. |

O telefone público continua saindo só quando o texto já é um número de 10 a 15 dígitos. Não há coluna separada de autorização e nenhuma foi criada. Grupo publicado sem esse número continua na lista.

Não há captura nova desta sessão. As provas são as suítes e o Postgres local. A publicação do DEV já autorizada deve usar o SHA desta branch, sem repetir as migrações de 03/12.
