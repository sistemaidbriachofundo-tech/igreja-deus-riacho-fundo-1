# Simulação Kairos — só leitura

Rota: `POST /rosters/by-ministry/{ministryId}/monthly-simulation`

Corpo: `{ "month": "2026-12" }`. O mês seguinte é `2027-01`.

Quem chama precisa ser liderança do Louvor na própria igreja. Membro e líder de outro ministério recebem 403.

A resposta é a prévia. Ela aplica habilitação, intervalo e bloqueio da semana. Não grava escala, não publica e não cria aviso. A gravação é outra rota, `.../monthly-simulation/save`, e não entra neste procedimento.

Não repetir `prepare-louvor` nem o SQL de reparo. As 189 vagas específicas vazias e as seis genéricas com histórico já estão fora de uma segunda passagem.
