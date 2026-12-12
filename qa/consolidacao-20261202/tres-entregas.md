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
| API Jest | 157 suítes passaram, 2 puladas; 1089 testes passaram, 5 pulados |
| web Vitest | 108 arquivos, 681 testes, mais 4 testes node |
| Convidado pede participação | PASS. Não cria integrante, não altera pessoa e não cria papel. A caixa de pedidos fica vazia. Grupo privado responde indisponível. Cadastro inativo explica a reativação pela secretaria e o pedido não é gravado de novo. |
| 6 grupos, 1 publicado sem o regex antigo | PASS em `friendship-groups.test.ts`. O grupo publicado permanece visível com telefone ausente. Texto não vira número. |
| 6 discipuladores e 7 acompanhados | PASS no Postgres descartável `idbrf_discipleship_isolated`, depois apagado. |
| 27 rascunhos e 189 vagas | PASS. Publicado e vaga ocupada permanecem. A repetição não regrava. Publicar janeiro não reabre a vaga publicada. |

O telefone público continua saindo só quando o texto já é um número de 10 a 15 dígitos. Não há coluna separada de autorização e nenhuma foi criada. Grupo publicado sem esse número continua na lista.

A publicação do DEV já autorizada deve usar o SHA desta branch, sem repetir as migrações de 03/12.

## Complemento da integração

O cadastro inativo passa a explicar que a secretaria reativa sem transformar o convidado em membro e sem abrir a área restrita. A tela lê essa frase do JSON, inclusive quando o status é 403. Aceitar pedido de pessoa inativa também não amplia o papel. Grupo publicado com contato “não informado” continua na lista e não ganha WhatsApp. O convidado não abre a caixa de pedidos nem o grupo privado.

`positionsForModule` declara a lista como `PositionRule[]`. Sem isso, a suíte do Louvor legado e a suíte isolada de escala não compilam, porque o template e a regra gravada não são o mesmo tipo. A reconciliação não muda.

A home exportada mantém a seção quando a consulta não carrega. Captura local do build, sem API e sem banco, em 1440 e 390.
