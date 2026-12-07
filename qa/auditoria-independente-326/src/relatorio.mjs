function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function percent(value) {
  if (value == null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function toCsv(cases) {
  const headers = ["id", "persona", "rota", "funcao", "modulo", "severidade", "status", "esperado", "obtido", "etapaApiBanco", "correcaoReteste", "classe"];
  const lines = [headers.join(",")];
  for (const item of cases) {
    lines.push(headers.map(header => `"${String(item[header] ?? "").replaceAll('"', '""')}"`).join(","));
  }
  return `${lines.join("\n")}\n`;
}

function externosSection(externos) {
  const casos = externos?.casos ?? [];
  if (!casos.length) {
    return `<h2>Casos externos e publicados</h2><p>Sem leitura separada nesta geração. Esses casos não entram na contagem da matriz.</p>`;
  }
  const rows = casos.map(item => `
    <tr>
      <td><code>${escapeHtml(item.id)}</code></td>
      <td>${escapeHtml(item.ambiente)}</td>
      <td>${escapeHtml(item.status)}</td>
      <td>${escapeHtml(item.esperado)}</td>
      <td>${escapeHtml(item.obtido)}</td>
    </tr>`).join("");
  return `<h2>Casos externos e publicados</h2>
    <p>${escapeHtml(externos.nota ?? "")} Esta seção não entra na contagem, na cobertura nem na aprovação da matriz. Nenhum item daqui é PASS funcional.</p>
    <table><thead><tr><th>ID</th><th>Ambiente</th><th>Leitura</th><th>Esperado</th><th>Obtido</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function toHtml(report) {
  const summary = report.resumo;
  const rows = report.casos.map(item => `
    <tr data-status="${escapeHtml(item.status)}" data-persona="${escapeHtml(item.persona)}" data-modulo="${escapeHtml(item.modulo)}" data-severity="${escapeHtml(item.severidade)}">
      <td><code>${escapeHtml(item.id)}</code></td>
      <td>${escapeHtml(item.persona)}</td>
      <td><code>${escapeHtml(item.rota)}</code></td>
      <td>${escapeHtml(item.funcao)}</td>
      <td>${escapeHtml(item.status)}</td>
      <td>${escapeHtml(item.severidade)}</td>
      <td>${escapeHtml(item.esperado)}</td>
      <td>${escapeHtml(item.obtido)}</td>
      <td>${escapeHtml(item.etapaApiBanco)}</td>
      <td>${escapeHtml(item.correcaoReteste)}</td>
    </tr>`).join("");
  const deltaRows = (report.delta ?? []).map(item => `
    <tr>
      <td><code>${escapeHtml(item.id)}</code></td>
      <td>${escapeHtml(item.persona)}</td>
      <td>${escapeHtml(item.de)}</td>
      <td>${escapeHtml(item.para)}</td>
      <td>${escapeHtml(item.funcao)}</td>
    </tr>`).join("");
  const failRows = report.casos.filter(item => item.status === "FAIL").map(item => `
    <li><code>${escapeHtml(item.id)}</code> ${escapeHtml(item.severidade)} · ${escapeHtml(item.persona)} · ${escapeHtml(item.rota)} — ${escapeHtml(item.obtido)}</li>`).join("");
  const personas = [...new Set(report.casos.map(item => item.persona))].sort();
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Auditoria independente #326</title>
  <style>
    :root { color-scheme: light; --ink: #1c1917; --line: #d6d3d1; --paper: #fafaf9; --mark: #9f1239; }
    body { margin: 0; font: 16px/1.45 "Iowan Old Style", Palatino, Georgia, serif; color: var(--ink); background: var(--paper); }
    header, main { max-width: 1180px; margin: 0 auto; padding: 24px 20px; }
    h1 { font-size: 2rem; line-height: 1.15; margin: 0 0 8px; }
    h2 { font-size: 1.25rem; margin: 28px 0 8px; }
    p, li { max-width: 74ch; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
    .meta span, .filters label { border: 1px solid var(--line); padding: 6px 10px; background: white; }
    table { width: 100%; border-collapse: collapse; background: white; font-size: 0.92rem; }
    th, td { border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; padding: 8px; }
    th { position: sticky; top: 0; background: #f5f5f4; }
    tr[data-status="FAIL"] td:nth-child(5) { color: var(--mark); font-weight: 700; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.84em; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 16px; }
    a { color: #1d4ed8; }
  </style>
</head>
<body>
  <header>
    <h1>Auditoria independente do gate #326</h1>
    <p>Matriz do SHA <code>${escapeHtml(summary.sha)}</code>, executada em API e Postgres locais descartáveis. A leitura anônima da API QA publicada fica na seção de canais externos e não vira sessão. PASS de jornada local exige afirmação funcional e releitura. WhatsApp está fora de escopo por decisão de 03/12. Geocódigo real, sandbox do Mercado Pago, e-mail real e push físico ficam registrados à parte e não viram PASS. A sessão publicada continua bloqueada sem canal autorizado. Isto não é aceite de produto.</p>
    <div class="meta">
      <span>SHA ${escapeHtml(summary.sha)}</span>
      <span>Ambiente ${escapeHtml(summary.ambiente)}</span>
      <span>PASS ${summary.contagens.PASS}</span>
      <span>FAIL ${summary.contagens.FAIL}</span>
      <span>BLOCKED ${summary.contagens.BLOCKED}</span>
      <span>NOT_RUN ${summary.contagens.NOT_RUN}</span>
      <span>FORA DE ESCOPO ${summary.contagens.FORA_DE_ESCOPO ?? 0}</span>
      <span>Cobertura ${percent(summary.cobertura)}</span>
      <span>Aprovação dos executados ${percent(summary.aprovacaoDosExecutados)}</span>
      <span>Aceite: não</span>
    </div>
    <p>${escapeHtml(summary.motivoAceite)}</p>
    ${summary.reexecucao ? `<p>Recorte sem critérios CRIT e sem o delta: ${summary.reexecucao.contagens.PASS} PASS, ${summary.reexecucao.contagens.FAIL} FAIL, ${summary.reexecucao.contagens.BLOCKED} BLOCKED, ${summary.reexecucao.contagens.NOT_RUN} NOT_RUN, em ${summary.reexecucao.total} casos. O cabeçalho soma esse recorte com os critérios. As telas RF1 ficam de fora dessa soma.</p>` : ""}
    ${summary.criterios ? `<p>Critérios anteriores e estabilidade: ${summary.criterios.contagens.PASS} PASS, ${summary.criterios.contagens.FAIL} FAIL, ${summary.criterios.contagens.BLOCKED} BLOCKED, ${summary.criterios.contagens.FORA_DE_ESCOPO ?? 0} fora de escopo, em ${summary.criterios.total} casos.</p>` : ""}
    ${summary.deltaFb ? `<p>Delta fb2ab8b3: ${summary.deltaFb.contagens.PASS} PASS, ${summary.deltaFb.contagens.FAIL} FAIL, ${summary.deltaFb.contagens.BLOCKED} BLOCKED, em ${summary.deltaFb.total} casos. A central local não é a lista dos 21 avisos do QA publicado.</p>` : ""}
    ${summary.louvorProximo?.contagens?.BLOCKED ? `<p>Casos de Louvor em janeiro/2027 ainda bloqueados neste SHA: ${summary.louvorProximo.contagens.BLOCKED}.</p>` : "<p>Os oito casos de Louvor em janeiro/2027 entram na matriz quando a jornada local produz veredito.</p>"}
    ${summary.rf1 ? `<p>Caderno RF1 #387–389, fora da contagem dos 190: ${summary.rf1.contagens.PASS} PASS, ${summary.rf1.contagens.FAIL} FAIL, ${summary.rf1.contagens.BLOCKED} BLOCKED, em ${summary.rf1.total} telas. A comparação é com as regras aprovadas na issue #387 e com a arte versionada. O PDF original do caderno não está neste checkout. <a href="roteiro.html">Roteiro por perfil</a>.</p>` : `<p><a href="roteiro.html">Roteiro por perfil</a>.</p>`}
    ${summary.reteste0412 ? `<p>Prioridade 04/12, fora da soma dos 190: ${summary.reteste0412.contagens.PASS} PASS, ${summary.reteste0412.contagens.FAIL} FAIL, ${summary.reteste0412.contagens.BLOCKED} BLOCKED, em ${summary.reteste0412.total} casos. QA-CAIXA no modo qa foi calculado na função pura. A API local permaneceu sem stage qa. Saídas em <code>saidas-backend/</code>.</p>` : ""}
  </header>
  <main>
    <h2>Falhas deste SHA</h2>
    <ul>${failRows || "<li>Nenhuma falha estrutural.</li>"}</ul>
    <p>Cobertura é (PASS + FAIL) / total. Casos bloqueados continuam no denominador e não entram na taxa de aprovação. A taxa de aprovação usa só o que foi de fato julgado no fonte.</p>
    <h2>Coordenação</h2>
    <p>Reteste do SHA <code>${escapeHtml(summary.sha)}</code>. A matriz local não aprova a API QA publicada nem o DEV autenticado. Os canais externos continuam separados: geocódigo, Mercado Pago sandbox, e-mail e push físico.</p>
    ${report.migracoes ? `<p>Checkout com ${report.migracoes.total} migrações. birthday_notice_subjects: ${report.migracoes.birthdayNoticeSubjects ? "presente" : "ausente"}. ministry_event_rosters: ${report.migracoes.ministryEventRosters ? "presente" : "ausente"}. app_notices: ${report.migracoes.appNotices ? "presente" : "ausente"}.</p>` : ""}
    ${externosSection(report.externos)}
    ${report.delta ? `<h2>Diferença contra ${escapeHtml(report.compareLabel)} <code>${escapeHtml(report.compareSha)}</code></h2>
    <p>${report.delta.length} casos mudaram de status. O restante permaneceu igual. Esta diferença não promove o SHA comparado.</p>
    <table><thead><tr><th>Caso</th><th>Perfil</th><th>Este SHA</th><th>Comparado</th><th>Função</th></tr></thead><tbody>${deltaRows || "<tr><td colspan=\"5\">Nenhuma mudança de status.</td></tr>"}</tbody></table>` : ""}
    <h2>Matriz por perfil, rota e função</h2>
    <div class="filters">
      <label>Status <select id="status"><option value="">Todos</option><option>PASS</option><option>FAIL</option><option>BLOCKED</option><option>NOT_RUN</option><option>FORA_DE_ESCOPO</option></select></label>
      <label>Perfil <select id="persona"><option value="">Todos</option>${personas.map(persona => `<option>${escapeHtml(persona)}</option>`).join("")}</select></label>
      <label>Função <select id="modulo"><option value="">Todas</option>${[...new Set(report.casos.map(item => item.modulo))].sort().map(modulo => `<option>${escapeHtml(modulo)}</option>`).join("")}</select></label>
      <label>Busca <input id="query" type="search" placeholder="Rota, função ou ID"></label>
    </div>
    <table id="matriz">
      <thead><tr><th>ID</th><th>Perfil</th><th>Rota</th><th>Função</th><th>Status</th><th>Severidade</th><th>Esperado</th><th>Obtido</th><th>API/banco</th><th>Correção e reteste</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </main>
  <script>
    const status = document.querySelector("#status");
    const persona = document.querySelector("#persona");
    const modulo = document.querySelector("#modulo");
    const query = document.querySelector("#query");
    const rows = [...document.querySelectorAll("#matriz tbody tr")];
    function apply() {
      const text = query.value.trim().toLowerCase();
      for (const row of rows) {
        const visible = (!status.value || row.dataset.status === status.value)
          && (!persona.value || row.dataset.persona === persona.value)
          && (!modulo.value || row.dataset.modulo === modulo.value)
          && (!text || row.textContent.toLowerCase().includes(text));
        row.hidden = !visible;
      }
    }
    status.addEventListener("change", apply);
    persona.addEventListener("change", apply);
    modulo.addEventListener("change", apply);
    query.addEventListener("input", apply);
  </script>
</body>
</html>
`;
}

export function toRoteiro(report) {
  const groups = new Map();
  for (const item of report.casos) {
    const list = groups.get(item.persona) ?? [];
    list.push(item);
    groups.set(item.persona, list);
  }
  const sections = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "pt-BR")).map(([persona, items]) => {
    const rows = items.map(item => `<tr data-status="${escapeHtml(item.status)}">
      <td><code>${escapeHtml(item.id)}</code></td>
      <td>${escapeHtml(item.rota)}</td>
      <td>${escapeHtml(item.funcao)}</td>
      <td>${escapeHtml(item.status)}</td>
      <td>${escapeHtml(String(item.obtido).slice(0, 280))}</td>
    </tr>`).join("");
    return `<section><h2>${escapeHtml(persona)}</h2>
      <p>Abrir cada rota com a conta sintética deste perfil, no viewport indicado pelo caso. Conferir o resultado da coluna obtido. Não usar esta página como aceite publicado.</p>
      <table><thead><tr><th>Caso</th><th>Rota</th><th>O que fazer</th><th>Resultado</th><th>O que saiu</th></tr></thead><tbody>${rows}</tbody></table>
    </section>`;
  }).join("");
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Roteiro por perfil — SHA ${escapeHtml(report.sha)}</title>
  <style>
    body { font-family: "Segoe UI", sans-serif; margin: 24px; color: #162d28; background: #f4f5f0; }
    h1, h2 { font-family: Georgia, serif; font-weight: 500; }
    table { width: 100%; border-collapse: collapse; background: #fff; margin-bottom: 28px; }
    th, td { border-bottom: 1px solid #d8e0d9; text-align: left; padding: 8px; vertical-align: top; }
    tr[data-status="FAIL"] td:nth-child(4) { color: #8a2a1a; font-weight: 700; }
    tr[data-status="BLOCKED"] td:nth-child(4) { color: #85520a; font-weight: 700; }
    code { font-size: 0.9em; }
  </style>
</head>
<body>
  <h1>Roteiro por perfil</h1>
  <p>SHA <code>${escapeHtml(report.sha)}</code>. Ambiente local descartável. A sessão do DEV publicado não entra neste roteiro. WhatsApp está fora de escopo.</p>
  ${sections}
</body>
</html>`;
}
