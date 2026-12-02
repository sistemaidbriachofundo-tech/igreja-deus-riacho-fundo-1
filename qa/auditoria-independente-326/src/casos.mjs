import fs from "node:fs";
import path from "node:path";
import { findEndpoints } from "./papel.mjs";
import { shellKeys } from "./nav.mjs";
import { caseRow } from "./veredito.mjs";
import { INSCRICAO_ESPERADO, INSCRICAO_FUNCAO } from "./inscricao.mjs";

const BLOCKED_E2E = {
  tipo: "bloqueio",
  motivo: "SEM_SESSAO_PUBLICADA",
  e2ePublicado: false,
  detalhe: "Sem credencial autorizada e sem o SHA publicado consolidado. SSO e MFA permanecem ligados. Nenhum serviço, banco ou pagamento real foi chamado. Leitura de código não conta como E2E.",
};

function pass(fields) {
  return caseRow({
    ...fields,
    status: "PASS",
    etapaApiBanco: fields.etapaApiBanco ?? "leitura de fonte; banco não consultado",
    correcaoReteste: fields.correcaoReteste ?? "Repetir no SHA consolidado e, para a jornada, no DEV publicado.",
    evidencia: { tipo: "codigo", e2ePublicado: false, ...fields.evidencia },
  });
}

function fail(fields) {
  return caseRow({
    ...fields,
    status: "FAIL",
    etapaApiBanco: fields.etapaApiBanco ?? "leitura de fonte; banco não consultado",
    correcaoReteste: fields.correcaoReteste ?? "Corrigir no SHA de integração e reexecutar este runner nesse SHA.",
    evidencia: { tipo: "codigo", e2ePublicado: false, ...fields.evidencia },
  });
}

function blocked(fields) {
  return caseRow({
    ...fields,
    status: "BLOCKED",
    etapaApiBanco: "não executada",
    correcaoReteste: fields.correcaoReteste ?? "Executar no DEV publicado do SHA consolidado, com acesso autorizado, sem desligar SSO/MFA.",
    evidencia: fields.evidencia ?? BLOCKED_E2E,
  });
}

export function pendingCountIsScoped(source) {
  const countAt = source.indexOf("rosterAssignment.count");
  if (countAt < 0) return false;
  const window = source.slice(countAt, countAt + 500);
  if (/ministryId/.test(window)) return true;
  const whereName = window.match(/roster:\s*([A-Za-z_][A-Za-z0-9_]*)/)?.[1]
    ?? window.match(/where:\s*\{\s*\.\.\.([A-Za-z_][A-Za-z0-9_]*)/)?.[1];
  if (!whereName) return false;
  const declaration = source.indexOf(`const ${whereName}`);
  if (declaration < 0) return false;
  const declarationBody = source.slice(declaration, declaration + 700);
  if (/ministryId/.test(declarationBody) && /LIDER_MINISTERIO/.test(declarationBody)) return true;
  const helper = declarationBody.match(/this\.([A-Za-z_][A-Za-z0-9_]*)/)?.[1];
  if (!helper) return false;
  const helperAt = source.indexOf(`private async ${helper}`) >= 0
    ? source.indexOf(`private async ${helper}`)
    : source.indexOf(helper);
  const helperBody = source.slice(helperAt, helperAt + 1400);
  return /ministryId/.test(helperBody) && /LIDER_MINISTERIO/.test(helperBody);
}

function read(root, relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, "utf8");
}

function includesAll(text, parts) {
  return parts.every(part => text.includes(part));
}

function endpointRoles(endpoints, method, route) {
  const found = findEndpoints(endpoints, method, route);
  if (found.length === 0) return { missing: true, roles: [], unresolved: [], files: [] };
  return {
    missing: false,
    roles: [...new Set(found.flatMap(item => item.roles))].sort(),
    unresolved: [...new Set(found.flatMap(item => item.unresolved))],
    files: [...new Set(found.map(item => item.file))],
  };
}

function denies(info, role) {
  return !info.missing && info.unresolved.length === 0 && !info.roles.includes(role);
}

function allows(info, role) {
  return !info.missing && info.unresolved.length === 0 && info.roles.includes(role);
}

function roleCase({ id, persona, rota, funcao, modulo, severidade, info, role, allow }) {
  const base = {
    id, persona, rota, funcao, modulo, severidade,
    jornadaObrigatoria: true,
    classe: "rbac-fonte",
    evidencia: { arquivo: info.files.join(", ") || rota, detalhe: "" },
  };
  if (info.missing) {
    return fail({ ...base, esperado: `${methodLabel(allow)} ${role}`, obtido: "Endpoint ausente no fonte.", evidencia: { ...base.evidencia, detalhe: "Rota não encontrada nos controllers." } });
  }
  if (info.unresolved.length) {
    return blocked({
      ...base,
      esperado: `${methodLabel(allow)} ${role}`,
      obtido: `Papel não resolvido: ${info.unresolved.join(", ")}.`,
      evidencia: { tipo: "bloqueio", motivo: "PAPEL_NAO_RESOLVIDO", e2ePublicado: false, detalhe: info.unresolved.join(", ") },
    });
  }
  const present = info.roles.includes(role);
  const ok = allow ? present : !present;
  const row = {
    ...base,
    esperado: allow ? `${role} autorizado em @Roles` : `${role} ausente de @Roles`,
    obtido: `@Roles: ${info.roles.join(", ") || "(vazio)"}`,
    evidencia: { ...base.evidencia, detalhe: `@Roles efetivo: ${info.roles.join(", ") || "(vazio)"}` },
  };
  return ok ? pass(row) : fail(row);
}

function methodLabel(allow) {
  return allow ? "autoriza" : "nega";
}

function menuCase(nav, id, persona, roles, deniedKeys, requiredKeys = []) {
  if (!nav.ok) {
    return blocked({
      id, persona, rota: "/app/", funcao: "Menu do perfil", modulo: "navegacao", severidade: "P0",
      jornadaObrigatoria: true, classe: "menu",
      esperado: `Menu sem ${deniedKeys.join(", ")}`,
      obtido: nav.error,
      evidencia: { tipo: "bloqueio", motivo: "MENU_NAO_CARREGADO", e2ePublicado: false, detalhe: nav.error },
    });
  }
  const keys = shellKeys(nav.nav, roles);
  const leaked = deniedKeys.filter(key => keys.includes(key));
  const missing = requiredKeys.filter(key => !keys.includes(key));
  const ok = leaked.length === 0 && missing.length === 0;
  const row = {
    id, persona, rota: "/app/", funcao: "Itens visíveis no menu", modulo: "navegacao", severidade: "P0",
    jornadaObrigatoria: true, classe: "menu",
    esperado: `Contém ${requiredKeys.join(", ") || "—"}; não contém ${deniedKeys.join(", ")}`,
    obtido: keys.join(", "),
    evidencia: { arquivo: "apps/web/src/lib/persona-navigation.ts", detalhe: `shellAreasForRoles(${JSON.stringify(roles)}) = ${keys.join(", ")}` },
  };
  return ok ? pass(row) : fail(row);
}

export function telaCaseId(rota) {
  return `TELA-${rota.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toUpperCase() || "RAIZ"}`;
}

export function personaDaRota(rota) {
  if (rota.startsWith("/app/secretaria")) return "SECRETARIA";
  if (rota.startsWith("/app/pastoral")) return "PASTOR";
  if (rota.startsWith("/app/tesouraria")) return "TESOURARIA";
  if (rota.startsWith("/app/servir/atmosfera")) return "LIDER_ATMOSFERA";
  if (rota.startsWith("/app/servir/louvor")) return "LIDER_LOUVOR";
  if (rota.startsWith("/app/servir/meu-espaco")) return "MEMBRO";
  if (rota.startsWith("/app/convidado")) return "CONVIDADO";
  if (rota.startsWith("/app/site") || rota.startsWith("/app/editorial")) return "EDITOR_SITE";
  if (rota.startsWith("/app/acessos") || rota.startsWith("/app/gestao")) return "PLATFORM_ADMIN";
  if (!rota.startsWith("/app")) return "PORTAL";
  return "TRANSVERSAL";
}

const REQUIRED_ROUTES = [
  ["ROT-PORTAL", "PORTAL", "/", "Início do portal"],
  ["ROT-SECRETARIA-PESSOAS", "SECRETARIA", "/app/secretaria/pessoas/", "Pessoas da secretaria"],
  ["ROT-SECRETARIA-MAPA", "SECRETARIA", "/app/secretaria/pessoas/mapa/", "Mapa de pessoas"],
  ["ROT-SECRETARIA-NIVER", "SECRETARIA", "/app/secretaria/aniversariantes/", "Aniversariantes"],
  ["ROT-SECRETARIA-ADMISSAO", "SECRETARIA", "/app/secretaria/admissoes/", "Admissões"],
  ["ROT-PASTORAL-ORACAO", "PASTOR", "/app/pastoral/oracoes/", "Pedidos de oração"],
  ["ROT-PASTORAL-ADMISSAO", "PASTOR", "/app/pastoral/admissoes/", "Admissões na mesa pastoral"],
  ["ROT-TESOURARIA", "TESOURARIA", "/app/tesouraria/", "Caixa"],
  ["ROT-ATMOSFERA", "LIDER_ATMOSFERA", "/app/servir/atmosfera/", "Escala de Atmosfera"],
  ["ROT-LOUVOR", "LIDER_LOUVOR", "/app/servir/louvor/", "Escala de Louvor"],
  ["ROT-MEU-ESPACO", "MEMBRO", "/app/servir/meu-espaco/", "Minha escala"],
  ["ROT-SITE", "EDITOR_SITE", "/app/site/", "Mídia e conteúdo"],
  ["ROT-CONVIDADO", "CONVIDADO", "/app/convidado/", "Área do convidado"],
  ["ROT-EVENTOS", "MEMBRO", "/app/eventos/", "Eventos do membro"],
  ["ROT-EVENTOS-GESTAO", "TESOURARIA", "/app/eventos-gestao/", "Gestão de eventos"],
  ["ROT-ACESSOS", "PLATFORM_ADMIN", "/app/acessos/", "Acessos"],
  ["ROT-LOGIN", "PORTAL", "/login/", "Login"],
  ["ROT-CADASTRO", "CONVIDADO", "/cadastro/", "Cadastro de convidado"],
];

const JOURNEYS = [
  ["E2E-ADMIN-MFA", "PLATFORM_ADMIN", "/app/", "P0", "Entrar com MFA, abrir acessos e confirmar sessão"],
  ["E2E-PASTOR-ADMISSAO", "PASTOR", "/app/pastoral/admissoes/", "P0", "Aprovar admissão fictícia e ver a persistência"],
  ["E2E-SECRETARIA-PESSOAS", "SECRETARIA", "/app/secretaria/pessoas/", "P0", "Buscar, filtrar, paginar, cadastrar e recarregar"],
  ["E2E-TESOURARIA-OFX", "TESOURARIA", "/app/tesouraria/", "P0", "Lançar, aprovar, conciliar OFX duplicado e conferir saldo"],
  ["E2E-ATMOSFERA-JAN2027", "LIDER_ATMOSFERA", "/app/servir/atmosfera/", "P0", "Gerar, editar e publicar a escala de janeiro/2027"],
  ["E2E-LOUVOR-CICLO", "LIDER_LOUVOR", "/app/servir/louvor/", "P0", "Gerar, publicar e receber aceite da escala"],
  ["E2E-LIDER-MODULO", "LIDER_MODULO", "/app/ministerios/", "P1", "Ver só o módulo do grant e operar a escala desse módulo"],
  ["E2E-EDITOR-RASCUNHO", "EDITOR_SITE", "/app/site/", "P0", "Enviar imagem fictícia, salvar rascunho e não publicar"],
  ["E2E-PUBLICADOR-PORTAL", "PUBLICADOR_SITE", "/app/site/", "P0", "Publicar e conferir o conteúdo no portal"],
  ["E2E-MEMBRO-ESCALA", "MEMBRO", "/app/servir/meu-espaco/", "P0", "Confirmar ou recusar a própria escala e reabrir a conta"],
  ["E2E-CONVIDADO-APP", "CONVIDADO", "/app/", "P0", "Sair de /app/ para a área de convidado com sessão estável"],
  ["E2E-CONVIDADO-PAGAMENTO", "CONVIDADO", "/eventos/inscricao/", "P1", "Inscrição e pagamento sandbox, sem cobrança real"],
  ["E2E-NOTIFICACOES", "PASTOR", "/app/", "P1", "Abrir o sino, marcar lido e seguir o destino"],
  ["E2E-QR", "LIDER_MODULO", "/app/eventos-gestao/", "P1", "Ler QR de teste, repetir o mesmo QR e registrar presença"],
  ["E2E-RESP-320", "TRANSVERSAL", "/", "P1", "Percorrer os perfis em 320px"],
  ["E2E-RESP-390", "TRANSVERSAL", "/", "P1", "Percorrer os perfis em 390px"],
  ["E2E-RESP-1440", "TRANSVERSAL", "/", "P1", "Percorrer os perfis em 1440px"],
];

export function evaluateProduct(ctx) {
  const { root, endpoints, routes, nav } = ctx;
  const routeSet = new Set(routes.map(item => item.rota));
  const cases = [];

  for (const [id, persona, rota, funcao] of REQUIRED_ROUTES) {
    const exists = routeSet.has(rota);
    const row = {
      id, persona, rota, funcao: `Rota existe: ${funcao}`, modulo: "inventario", severidade: "P0",
      jornadaObrigatoria: true, classe: "rota",
      esperado: `${rota} publicada no app`,
      obtido: exists ? "page.tsx presente" : "page.tsx ausente",
      evidencia: { arquivo: exists ? routes.find(item => item.rota === rota)?.arquivo ?? rota : "apps/web/src/app", detalhe: exists ? "A rota está no inventário de páginas." : "Não há page.tsx para esta rota." },
    };
    cases.push(exists ? pass(row) : fail(row));
  }

  const home = read(root, "apps/web/src/app/page.tsx") ?? "";
  const anchors = includesAll(home, ['id="quem-somos"', 'id="agenda"']);
  cases.push((anchors ? pass : fail)({
    id: "PORTAL-ANCORAS", persona: "PORTAL", rota: "/", funcao: "Quem Somos e Agenda na home", modulo: "portal",
    severidade: "P1", jornadaObrigatoria: true, classe: "rota",
    esperado: "A home tem as âncoras quem-somos e agenda",
    obtido: anchors ? "Âncoras presentes" : "Âncora ausente",
    evidencia: { arquivo: "apps/web/src/app/page.tsx", detalhe: anchors ? "id quem-somos e id agenda encontrados." : "Uma das âncoras não está na home." },
  }));

  const aliasAgenda = routeSet.has("/agenda/");
  const aliasQuem = routeSet.has("/quem-somos/");
  cases.push((aliasAgenda && aliasQuem ? pass : fail)({
    id: "PORTAL-ROTAS-ALIAS", persona: "PORTAL", rota: "/agenda/", funcao: "Atalhos /agenda/ e /quem-somos/", modulo: "portal",
    severidade: "P2", jornadaObrigatoria: false, classe: "rota",
    esperado: "As duas rotas levam ao conteúdo da home",
    obtido: `agenda=${aliasAgenda}; quem-somos=${aliasQuem}`,
    evidencia: { arquivo: "apps/web/src/app", detalhe: "Rotas dedicadas, além das âncoras da home." },
    correcaoReteste: "A PR #332 adiciona estas rotas; confirmar no SHA consolidado.",
  }));

  cases.push(menuCase(nav, "MENU-ADMIN", "PLATFORM_ADMIN", ["PLATFORM_ADMIN"], ["convidado"], ["visao", "acessos", "secretaria", "tesouraria"]));
  cases.push(menuCase(nav, "MENU-PASTOR", "PASTOR", ["PASTOR"], ["acessos"], ["visao", "pastoral", "ministerios"]));
  cases.push(menuCase(nav, "MENU-SECRETARIA", "SECRETARIA", ["SECRETARIA"], ["tesouraria", "acessos"], ["secretaria", "carteirinha"]));
  cases.push(menuCase(nav, "MENU-TESOURARIA", "TESOURARIA", ["TESOURARIA"], ["secretaria", "acessos", "membros", "site"], ["tesouraria"]));
  cases.push(menuCase(nav, "MENU-EDITOR", "EDITOR_SITE", ["EDITOR_SITE"], ["tesouraria", "secretaria", "acessos", "atmosfera"], ["site"]));
  cases.push(menuCase(nav, "MENU-PUBLICADOR", "PUBLICADOR_SITE", ["PUBLICADOR_SITE"], ["tesouraria", "secretaria", "acessos"], ["site"]));
  cases.push(menuCase(nav, "MENU-MEMBRO", "MEMBRO", ["MEMBRO"], ["tesouraria", "secretaria", "acessos", "site", "atmosfera", "escalas"], ["meu-espaco", "carteirinha"]));
  cases.push(menuCase(nav, "MENU-CONVIDADO", "CONVIDADO", ["CONVIDADO"], ["tesouraria", "secretaria", "acessos", "site", "membros", "atmosfera", "escalas", "pastoral"], ["convidado"]));
  cases.push(menuCase(nav, "MENU-LIDER", "LIDER_MINISTERIO", ["LIDER_MINISTERIO"], ["tesouraria", "secretaria", "acessos", "site"], ["ministerios"]));

  if (nav.ok && typeof nav.nav.landingForRoles === "function") {
    const landing = nav.nav.landingForRoles(["CONVIDADO"]);
    cases.push((landing === "/app/convidado/" ? pass : fail)({
      id: "NAV-CONVIDADO-LANDING", persona: "CONVIDADO", rota: "/app/convidado/", funcao: "Página inicial do convidado",
      modulo: "acesso", severidade: "P0", jornadaObrigatoria: true, classe: "menu",
      esperado: "/app/convidado/", obtido: landing,
      evidencia: { arquivo: "apps/web/src/lib/persona-navigation.ts", detalhe: "landingForRoles([CONVIDADO])" },
    }));
    const emptyLanding = nav.nav.landingForRoles([]);
    const unaffiliated = typeof nav.nav.isUnaffiliatedAccount === "function" && nav.nav.isUnaffiliatedAccount([]);
    const emptyOk = emptyLanding === "/app/convidado/" && unaffiliated;
    cases.push((emptyOk ? pass : fail)({
      id: "NAV-SEM-PAPEL", persona: "CONVIDADO", rota: "/app/", funcao: "Conta autenticada sem papel interno",
      modulo: "acesso", severidade: "P1", jornadaObrigatoria: true, classe: "menu",
      esperado: "Sem papel publicado, a conta cai em /app/convidado/ e não herda a mesa",
      obtido: `landing=${emptyLanding}; isUnaffiliatedAccount=${typeof nav.nav.isUnaffiliatedAccount}`,
      evidencia: { arquivo: "apps/web/src/lib/persona-navigation.ts", detalhe: "Conta sem papel conhecido não pode permanecer em /app/." },
      correcaoReteste: "A PR #332 introduz isUnaffiliatedAccount. Repetir neste runner no SHA consolidado.",
    }));
  }

  const gate = read(root, "apps/web/src/components/AdminAccessGate.tsx") ?? "";
  const guestRedirect = gate.includes('grant.roleCode === "CONVIDADO"') && gate.includes('"/app/convidado/"');
  cases.push((guestRedirect ? pass : fail)({
    id: "NAV-CONVIDADO-REDIRECT", persona: "CONVIDADO", rota: "/app/", funcao: "Redireciona papel CONVIDADO para a própria área",
    modulo: "acesso", severidade: "P0", jornadaObrigatoria: true, classe: "menu",
    esperado: "O portão troca /app/ por /app/convidado/ quando todos os grants são CONVIDADO",
    obtido: guestRedirect ? "Trecho presente em AdminAccessGate" : "Trecho ausente",
    evidencia: { arquivo: "apps/web/src/components/AdminAccessGate.tsx", detalhe: "Presença do replace. A sessão publicada não foi aberta." },
  }));

  if (nav.ok) {
    const areas = nav.nav.shellAreasForRoles(["LIDER_MINISTERIO"]);
    const onlyAtmosfera = nav.nav.filterShellAreasByMinistries(areas, [{ id: "min-sint-atm", name: "Atmosfera", slug: "atmosfera" }]).map(area => area.key);
    const onlyLouvor = nav.nav.filterShellAreasByMinistries(areas, [{ id: "min-sint-lou", name: "Louvor", slug: "louvor" }]).map(area => area.key);
    const listOk = onlyAtmosfera.includes("atmosfera") && !onlyAtmosfera.includes("escalas")
      && onlyLouvor.includes("escalas") && !onlyLouvor.includes("atmosfera");
    cases.push((listOk ? pass : fail)({
      id: "NAV-LIDER-LISTA", persona: "LIDER_ATMOSFERA", rota: "/app/", funcao: "Atalho do outro ministério some quando a lista chega",
      modulo: "escalas", severidade: "P1", jornadaObrigatoria: true, classe: "menu",
      esperado: "Só Atmosfera esconde Louvor; só Louvor esconde Atmosfera",
      obtido: `atmosfera=[${onlyAtmosfera.join(", ")}]; louvor=[${onlyLouvor.join(", ")}]`,
      evidencia: { arquivo: "apps/web/src/lib/persona-navigation.ts", detalhe: "filterShellAreasByMinistries com lista de um slug." },
    }));
    const before = nav.nav.filterShellAreasByMinistries(
      areas,
      null,
      [{ roleCode: "LIDER_MINISTERIO", ministryId: "min-sint-atm" }],
    ).map(area => area.key);
    const leaked = before.includes("escalas") || before.includes("atmosfera");
    cases.push((leaked ? fail : pass)({
      id: "NAV-LIDER-ANTES-DA-LISTA", persona: "LIDER_ATMOSFERA", rota: "/app/", funcao: "Grant limitado não mostra o outro atalho antes da lista",
      modulo: "escalas", severidade: "P1", jornadaObrigatoria: true, classe: "menu",
      esperado: "Enquanto a lista não chega, o líder de um ministério não vê Louvor nem Atmosfera como atalho genérico",
      obtido: before.join(", "),
      evidencia: { arquivo: "apps/web/src/components/AppShell.tsx", detalhe: "ministries começa null e o filtro recebe o grant limitado." },
      correcaoReteste: "A PR #332 esconde os dois atalhos até a lista. Repetir no SHA consolidado.",
    }));
  }

  const atmosferaPage = read(root, "apps/web/src/app/app/servir/atmosfera/page.tsx") ?? "";
  const workspace = atmosferaPage.includes("ServingWorkspace");
  cases.push((workspace ? pass : fail)({
    id: "ATM-ROTA-WORKSPACE", persona: "LIDER_ATMOSFERA", rota: "/app/servir/atmosfera/", funcao: "A rota monta a área de escalas",
    modulo: "escalas", severidade: "P0", jornadaObrigatoria: true, classe: "rota",
    esperado: "A página usa ServingWorkspace",
    obtido: workspace ? "ServingWorkspace importado" : "ServingWorkspace ausente",
    evidencia: { arquivo: "apps/web/src/app/app/servir/atmosfera/page.tsx", detalhe: "Isto não prova que o skeleton some em sessão real." },
  }));
  cases.push(blocked({
    id: "ATM-SKELETON-RUNTIME", persona: "LIDER_ATMOSFERA", rota: "/app/servir/atmosfera/", funcao: "A escala abre e não permanece em carregamento",
    modulo: "escalas", severidade: "P0", jornadaObrigatoria: true, classe: "e2e-publicado",
    esperado: "Conteúdo utilizável da escala, não a frase de abertura permanente",
    obtido: "Não executado no browser. O fonte ainda tem estado de carregamento em MinistryDeskPage.",
    evidencia: { ...BLOCKED_E2E, detalhe: `${BLOCKED_E2E.detalhe} MinistryDeskPage contém “Abrindo escalas de Atmosfera”.` },
  }));

  const indicators = read(root, "apps/api/src/indicators/indicators.service.ts") ?? "";
  const scoped = pendingCountIsScoped(indicators);
  cases.push((scoped ? pass : fail)({
    id: "IND-PENDENTES-ESCOPO", persona: "LIDER_ATMOSFERA", rota: "/indicators/summary", funcao: "Pendências de escala no ministério do grant",
    modulo: "indicadores", severidade: "P1", jornadaObrigatoria: true, classe: "rbac-fonte",
    esperado: "A contagem de confirmações pendentes restringe ao ministério quando o ator é líder",
    obtido: scoped ? "O bloco de pendências usa ministryId" : "rosterAssignment.count filtra igreja/organização, sem ministryId",
    evidencia: { arquivo: "apps/api/src/indicators/indicators.service.ts", detalhe: "LIDER_MINISTERIO está em SUMMARY_ROLES e recebe este agregado." },
    correcaoReteste: "A PR #332 recorta o agregado. Repetir no SHA consolidado, com massa sintética.",
  }));

  const summary = endpointRoles(endpoints, "GET", "/indicators/summary");
  cases.push(roleCase({ id: "IND-NEGA-MEMBRO", persona: "MEMBRO", rota: "/indicators/summary", funcao: "Membro não lê indicadores da congregação", modulo: "indicadores", severidade: "P0", info: summary, role: "MEMBRO", allow: false }));
  cases.push(roleCase({ id: "IND-NEGA-CONVIDADO", persona: "CONVIDADO", rota: "/indicators/summary", funcao: "Convidado não lê indicadores da congregação", modulo: "indicadores", severidade: "P0", info: summary, role: "CONVIDADO", allow: false }));

  const search = endpointRoles(endpoints, "GET", "/persons/search");
  for (const role of ["MEMBRO", "CONVIDADO", "TESOURARIA", "EDITOR_SITE", "PUBLICADOR_SITE"]) {
    cases.push(roleCase({ id: `CRM-BUSCA-NEGA-${role}`, persona: role, rota: "/persons/search", funcao: "Busca de pessoas negada", modulo: "crm", severidade: "P0", info: search, role, allow: false }));
  }
  cases.push(roleCase({ id: "CRM-BUSCA-SECRETARIA", persona: "SECRETARIA", rota: "/persons/search", funcao: "Secretaria consulta pessoas", modulo: "crm", severidade: "P0", info: search, role: "SECRETARIA", allow: true }));

  const ofx = endpointRoles(endpoints, "POST", "/ledger/imports/ofx");
  cases.push(roleCase({ id: "FIN-OFX-TESOURARIA", persona: "TESOURARIA", rota: "/ledger/imports/ofx", funcao: "Importar OFX", modulo: "financeiro", severidade: "P0", info: ofx, role: "TESOURARIA", allow: true }));
  for (const role of ["MEMBRO", "CONVIDADO", "SECRETARIA", "EDITOR_SITE", "PASTOR", "LIDER_MINISTERIO"]) {
    cases.push(roleCase({ id: `FIN-OFX-NEGA-${role}`, persona: role, rota: "/ledger/imports/ofx", funcao: "OFX negado", modulo: "financeiro", severidade: "P0", info: ofx, role, allow: false }));
  }
  const approve = endpointRoles(endpoints, "POST", "/ledger/entries/:entryId/approve");
  cases.push(roleCase({ id: "FIN-APROVACAO-PASTOR", persona: "PASTOR", rota: "/ledger/entries/:entryId/approve", funcao: "Pastor aprova despesa", modulo: "financeiro", severidade: "P0", info: approve, role: "PASTOR", allow: true }));
  cases.push(roleCase({ id: "FIN-APROVACAO-NEGA-MEMBRO", persona: "MEMBRO", rota: "/ledger/entries/:entryId/approve", funcao: "Membro não aprova despesa", modulo: "financeiro", severidade: "P0", info: approve, role: "MEMBRO", allow: false }));

  const publishRoles = endpointRoles(endpoints, "POST", "/cms/site-layout/publish");
  const layout = read(root, "apps/api/src/cms/site-layout.service.ts") ?? "";
  const canPublish = layout.slice(layout.indexOf("canPublish"), layout.indexOf("canPublish") + 280);
  const serviceDeniesEditor = canPublish.includes("PUBLICADOR_SITE") && !canPublish.includes("EDITOR_SITE") && layout.includes("Você pode editar o site, mas publicar exige");
  cases.push((serviceDeniesEditor ? pass : fail)({
    id: "CMS-EDITOR-NAO-PUBLICA", persona: "EDITOR_SITE", rota: "/cms/site-layout/publish", funcao: "Editor salva rascunho e o serviço recusa publicar",
    modulo: "cms", severidade: "P0", jornadaObrigatoria: true, classe: "rbac-fonte",
    esperado: "canPublish não inclui EDITOR_SITE e publish lança proibição",
    obtido: serviceDeniesEditor ? "Regra encontrada no serviço" : "Regra de publicação não encontrada",
    evidencia: { arquivo: "apps/api/src/cms/site-layout.service.ts", detalhe: `Guard HTTP: ${publishRoles.roles.join(", ") || "(não lido)"}. A recusa efetiva está no serviço.` },
  }));
  const guardWide = publishRoles.roles.includes("EDITOR_SITE");
  cases.push((guardWide ? fail : pass)({
    id: "CMS-GUARD-MAIS-LARGO", persona: "EDITOR_SITE", rota: "/cms/site-layout/publish", funcao: "O guard HTTP da publicação não inclui o editor",
    modulo: "cms", severidade: "P2", jornadaObrigatoria: false, classe: "rbac-fonte",
    esperado: "POST publish não lista EDITOR_SITE no @Roles efetivo",
    obtido: publishRoles.roles.join(", ") || "(sem @Roles)",
    evidencia: { arquivo: publishRoles.files.join(", "), detalhe: "O serviço recusa, mas o guard da classe ainda deixa o editor chegar ao método." },
  }));
  cases.push(roleCase({
    id: "CMS-PUBLICADOR",
    persona: "PUBLICADOR_SITE",
    rota: "/cms/site-layout/publish",
    funcao: "Publicador consta da regra de publicação",
    modulo: "cms",
    severidade: "P0",
    info: {
      ...publishRoles,
      roles: canPublish.includes("PUBLICADOR_SITE") ? ["PUBLICADOR_SITE"] : publishRoles.roles,
      missing: !canPublish.includes("PUBLICADOR_SITE"),
      unresolved: [],
      files: ["apps/api/src/cms/site-layout.service.ts"],
    },
    role: "PUBLICADOR_SITE",
    allow: true,
  }));

  const month = endpointRoles(endpoints, "POST", "/rosters/by-ministry/:ministryId/month/:month");
  cases.push(roleCase({ id: "ESC-GERACAO-LIDER", persona: "LIDER_MINISTERIO", rota: "/rosters/by-ministry/:ministryId/month/:month", funcao: "Geração mensal existe para a liderança", modulo: "escalas", severidade: "P0", info: month, role: "LIDER_MINISTERIO", allow: true }));
  cases.push(roleCase({ id: "ESC-GERACAO-NEGA-MEMBRO", persona: "MEMBRO", rota: "/rosters/by-ministry/:ministryId/month/:month", funcao: "Membro não gera a escala do ministério", modulo: "escalas", severidade: "P0", info: month, role: "MEMBRO", allow: false }));
  const confirm = endpointRoles(endpoints, "POST", "/rosters/assignments/:assignmentId/confirm");
  cases.push(roleCase({ id: "ESC-CONFIRMA-MEMBRO", persona: "MEMBRO", rota: "/rosters/assignments/:assignmentId/confirm", funcao: "Membro confirma a própria escala", modulo: "escalas", severidade: "P0", info: confirm, role: "MEMBRO", allow: true }));
  cases.push(roleCase({ id: "ESC-CONFIRMA-NEGA-CONVIDADO", persona: "CONVIDADO", rota: "/rosters/assignments/:assignmentId/confirm", funcao: "Convidado não confirma escala de ministério", modulo: "escalas", severidade: "P1", info: confirm, role: "CONVIDADO", allow: false }));

  const notices = endpointRoles(endpoints, "GET", "/notifications");
  cases.push((notices.missing ? fail : blocked)({
    id: "NOTIF-DESTINATARIO", persona: "PASTOR", rota: "/notifications", funcao: "O sino só lista avisos do destinatário",
    modulo: "notificacoes", severidade: "P1", jornadaObrigatoria: true, classe: "e2e-publicado",
    esperado: "A lista vem filtrada pelo ator e a marcação de leitura persiste",
    obtido: notices.missing ? "Controller ausente" : `Endpoint presente sem prova de destinatário. @Roles: ${notices.roles.join(", ") || "(não declarado no controller)"}`,
    evidencia: notices.missing ? { arquivo: "apps/api/src/notifications", detalhe: "Controller não encontrado.", tipo: "codigo", e2ePublicado: false } : undefined,
  }));

  for (const route of routes) {
    const persona = personaDaRota(route.rota);
    const controlCount = route.botoes.length + route.formularios + route.campos;
    const inscricao = route.rota === "/eventos/inscricao/";
    cases.push(blocked({
      id: telaCaseId(route.rota),
      persona,
      rota: route.rota,
      funcao: inscricao
        ? INSCRICAO_FUNCAO
        : `Exercitar botões, formulários, filtros e persistência (${controlCount} controles lidos no fonte próximo)`,
      modulo: "tela",
      severidade: route.rota.startsWith("/app") ? "P1" : "P2",
      jornadaObrigatoria: route.rota.startsWith("/app"),
      classe: "e2e-publicado",
      esperado: inscricao
        ? INSCRICAO_ESPERADO
        : "Cada controle muda o estado esperado e o resultado permanece depois do recarregamento",
      obtido: controlCount
        ? `${route.botoes.length} botões, ${route.formularios} formulários, ${route.campos} campos inventariados e não acionados`
        : "A página delega a componentes; nenhum controle foi acionado",
    }));
  }

  for (const [id, persona, rota, severidade, funcao] of JOURNEYS) {
    cases.push(blocked({
      id, persona, rota, funcao, modulo: "jornada", severidade,
      jornadaObrigatoria: severidade === "P0" || severidade === "P1",
      classe: "e2e-publicado",
      esperado: funcao,
      obtido: "Não executado. Simulação local não substitui o DEV publicado.",
    }));
  }

  return cases.sort((a, b) => a.id.localeCompare(b.id));
}

function containsSecret(value) {
  if (Array.isArray(value)) return value.some(containsSecret);
  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, item]) => /senha|password|token|cookie|authorization|secret/i.test(key) || containsSecret(item));
  }
  return typeof value === "string" && /^(bearer\s+|sk_|ghp_|xox[baprs]-)/i.test(value);
}

export function fixtureSafety(qaRoot) {
  const raw = fs.readFileSync(path.join(qaRoot, "fixtures/massa-sintetica.json"), "utf8");
  const ofx = fs.readFileSync(path.join(qaRoot, "fixtures/extrato-sintetico.ofx"), "utf8");
  const massa = JSON.parse(raw);
  const emails = massa.pessoas.map(person => person.email);
  const safeEmails = emails.length > 0 && emails.every(email => email.endsWith("@example.test"));
  const noSecret = !containsSecret(massa) && !/password|bearer |ghp_|xox[baprs]-/i.test(ofx);
  const ofxSafe = ofx.includes("SINTETICO-QA-326-001") && ofx.includes("<ACCTID>00000000");
  return { safeEmails, noSecret, ofxSafe, pessoas: massa.pessoas.length };
}
