# Defeitos para o integrador

SHA avaliado: `fb2ab8b3df86dc5cf6a1d6b2c74c3d217c497e69`. Ambiente: API e Postgres locais descartáveis. O DEV publicado não foi usado como sessão.

## CRIT-COMPROVANTES (P1)
- Perfil: TESOURARIA
- Rota: /app/tesouraria/
- Obtido: Exceção local: locator.click: Error: strict mode violation: getByRole('button', { name: 'Aprovações' }) resolved to 2 elements:
    1) <button type="button">…</button> aka getByRole('button', { name: 'Aprovações', exact: true })
    2) <button type="button" class="treasury-overview_textAction__Msc0N">…</button> aka getByRole('button', { name: 'Abrir aprovações' })

Call log:
  - waiting for getByRole('button', { name: 'Aprovações' })

- Reteste: Repetir quando a dependência local existir, sem desligar MFA.

## CRIT-INSTAVEL-LOUVOR-JAN2027-RESPOSTA (P1)
- Perfil: TRANSVERSAL
- Rota: /
- Obtido: Repetições PASS/FAIL/FAIL. As passagens divergiram.
- Reteste: Repetir as três passagens no próximo SHA antes de tratar o caso como estável.

## Fora de escopo
- CRIT-NIVER-WHATSAPP e CRIT-NIVER-FORJAVEL: decisão de 03/12. Canal oficial é a central do aplicativo e o push com opt-in.

## Canais separados, sem PASS
- Geocódigo real, sandbox do Mercado Pago, e-mail real e push físico.
- Os 21 avisos do QA publicado não foram lidos. Nenhum push foi enviado.
