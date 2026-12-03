import { check } from "./http-local.mjs";

export const INSCRICAO_FUNCAO = "Abrir a inscrição sem evento, com slug inválido, com consulta lenta e com slug válido";

export const INSCRICAO_ESPERADO = "Sem o parâmetro evento, a página mostra na hora um estado útil com Voltar à agenda e não abre formulário. Slug inválido não consulta a API e não abre formulário. Consulta lenta mostra o tempo esgotado, e Tentar novamente troca o estado. Slug válido carrega o evento; a conta de convidado volta para ele, confirma a inscrição gratuita e vê o QR, sem intenção de pagamento.";

export const INSCRICAO_COPY = {
  agenda: "Voltar à agenda",
  missingTitle: "Selecione um evento publicado na agenda.",
  invalidTitle: "Este evento não está disponível para inscrição.",
  timeoutTitle: "A consulta do evento demorou demais. Tente novamente.",
  loading: "Carregando evento",
  formHeading: "Faça sua inscrição",
  guest: "Criar conta de convidado",
  confirm: "Confirmar inscrição",
  confirmed: "Inscrição confirmada",
  retry: "Tentar novamente",
  payment: "Continuar para o pagamento",
};

function usefulWithoutForm(view) {
  return Boolean(
    view
    && view.agenda
    && view.title
    && !view.loading
    && !view.form
    && !view.payment,
  );
}

export function julgarInscricao(obs) {
  const checks = [];
  for (const width of ["1440", "390"]) {
    const missing = obs.missing?.[width];
    checks.push(check(
      `em ${width}px, sem slug, o estado útil traz Voltar à agenda e não abre formulário`,
      usefulWithoutForm(missing) && missing.titleText === INSCRICAO_COPY.missingTitle,
      missing ? `${missing.ms} ms após recarregar; ${missing.excerpt}` : "sem leitura",
    ));
    const invalid = obs.invalid?.[width];
    checks.push(check(
      `em ${width}px, slug inválido explica o endereço e não consulta a API`,
      usefulWithoutForm(invalid) && invalid.titleText === INSCRICAO_COPY.invalidTitle && invalid.requests === 0,
      invalid ? `consultas ${invalid.requests}; ${invalid.excerpt}` : "sem leitura",
    ));
  }
  const timeout = obs.timeout;
  checks.push(check(
    "consulta lenta mostra o tempo esgotado e a nova tentativa troca o estado",
    Boolean(timeout?.shown && timeout?.retry && timeout?.changed && !timeout?.form && !timeout?.payment),
    timeout?.detail ?? "sem leitura",
  ));
  const valid = obs.valid;
  checks.push(check(
    "slug válido mostra o evento, a volta do convidado, a confirmação e o QR",
    Boolean(valid?.event && valid?.guestLink && valid?.returned && valid?.confirmed && valid?.qr && !valid?.payment),
    valid?.detail ?? "sem leitura",
  ));
  checks.push(check(
    "a releitura no Postgres fica CONFIRMED e sem intenção de pagamento",
    valid?.status === "CONFIRMED" && valid?.paymentIntents === 0 && valid?.rows === 1,
    valid ? `status ${valid.status ?? "ausente"}; linhas ${valid.rows ?? 0}; intenções ${valid.paymentIntents ?? "sem leitura"}` : "sem releitura",
  ));
  checks.push(check(
    "o aviso e o botão de recuperação cabem em 390px",
    obs.mobileOk === true,
    obs.mobileDetail ?? "sem medida",
  ));
  return checks;
}
