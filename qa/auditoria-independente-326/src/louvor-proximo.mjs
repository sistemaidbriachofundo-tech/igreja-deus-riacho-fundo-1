import fs from "node:fs";
import path from "node:path";
import { caseRow } from "./veredito.mjs";

const LABELS = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violão", "back vocal"];

const CASES = [
  ["LOUVOR-JAN2027-FUNCOES", "Cada culto de janeiro/2027 recebe a equipe completa por função configurada"],
  ["LOUVOR-JAN2027-HABILITADOS", "Só entra candidato explicitamente habilitado para a função"],
  ["LOUVOR-JAN2027-VAGA-ABERTA", "A vaga fica aberta quando não há candidato habilitado"],
  ["LOUVOR-JAN2027-MULTIFUNCAO", "Pessoa com mais de uma função não se repete no mesmo culto"],
  ["LOUVOR-JAN2027-RESPOSTA", "Confirmação, recusa e substituição são individuais e persistem"],
  ["LOUVOR-JAN2027-SEM-MINISTRO", "A geração não depende de o ministro montar a equipe"],
  ["LOUVOR-JAN2027-EXPORT", "A escala do mês sai em PDF e em planilha"],
  ["LOUVOR-JAN2027-RBAC", "Membro e convidado não geram a escala do Louvor"],
];

export function louvorSourceReady(root) {
  const file = path.join(root, "packages/shared/src/louvor-functions.ts");
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, "utf8").toLowerCase();
  return LABELS.every(label => text.includes(label));
}

export function louvorFollowUp(root, results = {}) {
  const ready = louvorSourceReady(root);
  return CASES.map(([id, funcao]) => {
    const local = results[id];
    if (local) {
      return caseRow({
        id,
        persona: "LIDER_LOUVOR",
        rota: "/app/servir/louvor/",
        funcao,
        modulo: "louvor-proximo",
        severidade: "P0",
        jornadaObrigatoria: true,
        classe: local.classe ?? "local-isolado",
        esperado: funcao,
        obtido: local.obtido,
        status: local.status,
        etapaApiBanco: local.etapaApiBanco ?? "API local e Postgres descartável",
        correcaoReteste: local.correcaoReteste ?? "Repetir a jornada de janeiro/2027 neste SHA.",
        evidencia: local.evidencia,
      });
    }
    return caseRow({
      id,
      persona: "LIDER_LOUVOR",
      rota: "/app/servir/louvor/",
      funcao,
      modulo: "louvor-proximo",
      severidade: "P0",
      jornadaObrigatoria: true,
      classe: "louvor-proximo",
      esperado: funcao,
      obtido: ready
        ? "O fonte deste SHA tem o catálogo de funções. A jornada local ainda não rodou contra a API."
        : "Este SHA não contém o catálogo de funções de Louvor.",
      status: "BLOCKED",
      etapaApiBanco: "não executada neste SHA",
      correcaoReteste: "Repetir com --product-root, --local-api e o Postgres descartável.",
      evidencia: {
        tipo: "bloqueio",
        motivo: ready ? "JORNADA_LOCAL_PENDENTE" : "AGUARDA_SHA_LOUVOR",
        e2ePublicado: false,
        detalhe: ready ? "Catálogo presente." : "Catálogo de funções ausente.",
      },
    });
  });
}
