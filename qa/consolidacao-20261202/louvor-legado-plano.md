# Plano seguro — vagas genéricas de Louvor no QA

Este plano não executa SQL, não altera pessoas reais e não toca HML nem produção. A correção vive no código: a próxima gravação do mês, feita pela liderança no aplicativo, reconcilia só o que pode mudar.

## O que a evidência mostrou

No DEV publicado (`a13fc83c`), a quinta 03/12 às 20h aparecia como `Louvor · thursday_evening`, com Equipe de Louvor 0 de 7 e a mensagem de vaga sem função. No Neon QA, somente leitura, havia 27 rascunhos de dez/2026 a jan/2027 e 189 vagas genéricas sem `qualification` e sem designação `PENDING` ou `CONFIRMED`. Também há escalas publicadas com função só no texto, sem `qualification`.

## O que o código passa a fazer

- Rascunho com vaga vazia e sem função vira as funções do culto: ministro, bateria, guitarra, baixo, teclado, violão, back vocal e outra função já habilitada no módulo. A quantidade de cada função é a gravada no culto; o modelo inicial usa 1.
- A gravação ocorre na mesma transação da escala do mês. A segunda gravação não recria vaga nem habilitação.
- Pessoa não ganha função por inferência. O mapa de habilitações permanece o que a liderança marcou.
- Escala publicada, histórico e designação já existente não são reescritos.
- Vaga antiga ocupada e sem função permanece com a mesma pessoa e pede revisão explícita. A liderança escolhe a função na escala; a pessoa não sai sozinha.
- O título visível usa `quinta-feira à noite`, `domingo de manhã` e `domingo à noite`. A chave `thursday_evening` continua só no tipo interno.

## Como ajustar o QA, sem SQL compartilhado

1. Publicar esta correção só no DEV, depois da revisão. Não rodar migração destrutiva. Não ligar semente.
2. Entrar como liderança geral do Louvor, não como ministro escalado.
3. Abrir a simulação de dezembro/2026, sortear e salvar o rascunho. Repetir em janeiro/2027.
4. Conferir um culto de quinta: sete funções, nomes só de quem foi habilitado, vaga sem habilitado com a função e o motivo, título em português.
5. Salvar de novo. A segunda vez não deve criar nem apagar vaga.
6. Não usar este fluxo numa escala já publicada. Ela continua como está, com o título apenas exibido em português.
7. Se aparecer vaga ocupada sem função, usar Definir função na escala. Isso grava a função e mantém a pessoa.

Nenhum script deste repositório deve ser apontado ao Neon QA, à HML ou à produção para esta correção.
