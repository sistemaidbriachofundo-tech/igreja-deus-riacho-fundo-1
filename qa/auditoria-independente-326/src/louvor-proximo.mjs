import fs from "node:fs";
import path from "node:path";
import { caseRow } from "./veredito.mjs";

const LABELS = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violão", "backing"];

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

export function louvorFollowUp(root) {
  const ready = louvorSourceReady(root);
  return CASES.map(([id, funcao]) => caseRow({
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
      ? "O fonte deste SHA tem o catálogo de funções. A jornada local ainda precisa rodar contra a API deste mesmo SHA."
      : "Este SHA não contém packages/shared/src/louvor-functions.ts. O delta está no commit seguinte de #332.",
    status: "BLOCKED",
    etapaApiBanco: "não executada neste SHA",
    correcaoReteste: "Repetir com --product-root no SHA de6280f01953501bbd595862d92ef710beaa403c e a API local desse checkout.",
    evidencia: {
      tipo: "bloqueio",
      motivo: ready ? "JORNADA_LOCAL_PENDENTE" : "AGUARDA_SHA_LOUVOR",
      e2ePublicado: false,
      detalhe: ready ? "Catálogo presente." : "Catálogo de funções ausente em 7af5200a.",
    },
  }));
}
