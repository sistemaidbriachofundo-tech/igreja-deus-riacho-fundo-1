# Plano de massa — Grupos de Amizade no DEV

A massa abaixo é local e fictícia. Ela reproduz o formato visto no DEV publicado (6 grupos, 5 sem `public_listed`, 1 publicado, nenhum WhatsApp já compatível com `^[0-9]{10,15}$`). Não publica, altera ou apaga registros existentes. Não envia WhatsApp. Não usa HML nem produção.

Fixture: `LEGACY_QA_FRIENDSHIP_SNAPSHOT` em `packages/shared/src/friendship-groups.ts`.

| Caso | Entrada | Esperado no portal público e no catálogo de membro/convidado |
| --- | --- | --- |
| Publicado com telefone formatado | Grupo Centro, `public_listed`, contato `(61) 99999-0000` | Aparece. Contato normalizado `5561999990000`. Mapa com ponto aproximado de Riacho Fundo I. Sem o endereço `casa 4`. CTA Pedir para participar. |
| Publicado sem telefone | O mesmo grupo com contato nulo | Aparece. Sem link de WhatsApp. CTA de login com retorno `?grupo=`. |
| Contato que não é telefone | `não informado` | Aparece se estiver publicado. Nenhum número é inventado. |
| Não publicado | Os outros cinco, mesmo com telefone | Não aparece na API pública, nem por id. Pedido de entrada responde como grupo indisponível. |
| Privado da própria pessoa | Pessoa líder ou integrante | Continua na área logada, com o endereço só para quem já participa. |

Demonstração local: os testes de `friendship-groups`, `public-portal.service`, `group-requests.service`, `groups.service` e `published-friendship-groups` usam essa fixture. Para uma base descartável, cadastrar só cópias desses nomes pela liderança, publicar e despublicar o Grupo Centro, e apagar a base ao final. Não reutilizar ids de grupos já gravados no Neon QA.
