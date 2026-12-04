import assert from "node:assert/strict";
import test from "node:test";
import { draftSaveContract, externalChannels, moduleSeparation, samePeople } from "../src/delta-fb2.mjs";
import { caseRow } from "../src/veredito.mjs";

test("gravar o rascunho não chama outro sorteio", () => {
  const source = `
    export async function persistRosterDraft() {
      const saved = await saveRosterMonth(ministryId, token, input);
      return saved;
    }
    const explanations = {};
    async function save() {
      const result = await persistRosterDraft(ministryId, token, input);
      action: "Salvar rascunho"
    }
    async function applyLegacy() {}
  `;
  const contract = draftSaveContract(source);
  assert.equal(contract.callsSave, true);
  assert.equal(contract.redraws, false);
  assert.equal(contract.buttonSavesDraft, true);
});

test("um resorteio dentro do salvar reprova o contrato", () => {
  const source = `
    export async function persistRosterDraft() {
      await simulateRosterMonth(ministryId, token, input);
      await saveRosterMonth(ministryId, token, input);
    }
    const explanations = {};
  `;
  assert.equal(draftSaveContract(source).redraws, true);
});

test("Secretaria e Conexão não se misturam no fonte", () => {
  const boundary = moduleSeparation({
    secretary: "Pessoas Admissões",
    connection: 'active="conexao" id="trilha" id="grupos" id="pedidos"',
    journey: "Pendências da caminhada",
    shell: '/app/secretaria/pessoas/ /app/secretaria/aniversariantes/ Trilha da Conexão id: "grupos"',
  });
  assert.deepEqual(boundary.leaked, []);
  assert.equal(boundary.ownRoute, true);
  assert.equal(boundary.anchors, true);
  assert.equal(boundary.renamed, true);
});

test("a segunda gravação precisa conservar as mesmas pessoas", () => {
  assert.equal(samePeople(["a", "b"], ["a", "b"]), true);
  assert.equal(samePeople(["a"], ["a", "b"]), false);
  assert.equal(samePeople([], []), false);
});

test("canais externos não viram PASS e WhatsApp aceita fora de escopo", () => {
  const channels = externalChannels({
    mercadoPagoSource: 'const stage = (env.MERCADO_PAGO_ENV ?? "mock"); throw new Error("A cobrança real do Mercado Pago não está habilitada");',
    mailTransport: "test",
  });
  assert.equal(channels.pagamento.status, "BLOCKED");
  assert.equal(channels.email.status, "BLOCKED");
  assert.equal(channels.push.status, "BLOCKED");
  const row = caseRow({
    id: "CRIT-NIVER-WHATSAPP",
    persona: "SECRETARIA",
    rota: "/app/secretaria/aniversariantes/",
    funcao: "fora de escopo",
    modulo: "criterio-aceite",
    severidade: "P1",
    jornadaObrigatoria: false,
    classe: "criterio-aceite",
    esperado: "fora",
    obtido: "decisão",
    status: "FORA_DE_ESCOPO",
    evidencia: { tipo: "bloqueio", motivo: "DECISAO_03_12_FORA_DE_ESCOPO", detalhe: "decisão", e2ePublicado: false },
    etapaApiBanco: "local",
    correcaoReteste: "não reabrir",
  });
  assert.equal(row.status, "FORA_DE_ESCOPO");
});
