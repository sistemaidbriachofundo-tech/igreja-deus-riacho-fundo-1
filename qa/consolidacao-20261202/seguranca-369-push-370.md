# Segurança #369 e avisos #370

Base: `a3a11f60b336020449a62db738600ea31c7d172b`.
Isto não é aceite. `main`, HML, produção, alias e o Neon QA não foram alterados. A migração nova não foi aplicada em banco compartilhado.

## Revisão

A #369 (`3c94daf4`, nesta branch `546566d4`) não tem migração. O número do grupo só sai com prova do titular, finalidade `GROUP_PUBLIC_CONTACT` e o escopo pedido, sem revogação. Portal, detalhe e catálogo passam prova nula, então o telefone não sai. O grupo publicado continua na lista. O pedido interno permanece. O texto do cadastro administrativo continua normalizado para a liderança editar; isso não é consentimento.

A #370 (`ca4d51f3`, nesta branch `db683efe`) acrescenta só a tabela `app_notices`: índice por igreja, destinatário e data, e chaves para `churches` e `persons` com exclusão em cascata. Não altera nem apaga tabela existente. `organization_id` fica gravado sem chave estrangeira, no mesmo formato de `birthday_notices`. O push, quando as variáveis da escala existem, mostra na tela bloqueada apenas “ID Riacho 1” e “Você tem um aviso no aplicativo.” Sem essas variáveis, o aviso fica no aplicativo. A pausa do destinatário ainda lê o registro de consentimento já existente e não envia WhatsApp.

## Plano da migração, sem executar no QA

1. Banco descartável local, já executado e apagado: `20261203193000_app_notices` aplicou depois das migrações anteriores. A tabela ficou com as duas chaves estrangeiras.
2. Banco compartilhado de DEV: não aplicar até autorização específica desta migração. Não repetir as migrações de 03/12.
3. HML e produção ficam fora.

## Provas

| Verificação | Resultado |
| --- | --- |
| shared | 135 passaram |
| API Jest | 158 suítes passaram, 2 puladas; 1097 testes passaram, 5 pulados |
| web Vitest | 108 arquivos, 682 testes |
| Migração local | `20261203193000_app_notices` aplicou no banco `idbrf_app_notices_isolated`, que foi apagado |
| Builds | API e web passaram. Export estático: 50 páginas, 20 rotas, 1554 referências |

O redesign da #374 e as frentes #371, #372 e #373 não entram neste passo. A #368 não foi usada para sobrescrever código. Screenshots 1440, 768 e 360/390 do redesign ficam para a consolidação visual, depois da revisão.
