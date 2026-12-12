import { describe, expect, it } from "@jest/globals";
import { BadRequestException } from "@nestjs/common";
import { RF1_SERVICE_ORDER_DEFAULTS as p, brasiliaInstant, buildOperationalFloor, buildServiceMoments, chooseRoleCandidate, exceptionFor, liturgySchedule, monthServiceDates, parseOrderRules, RIACHO_MICROPHONES, sanitizePublicLiturgyText } from "./service-order-planning.domain";

describe("OC: regras e prévia mensal", () => {
  it("gera 13 cultos no mês em Brasília, com domingo manhã/noite e quinta", () => {
    const rows = monthServiceDates(2026, 12, p);
    expect(rows).toHaveLength(13);
    expect(rows[0].serviceAt).toBe("2026-12-03T23:00:00.000Z");
    expect(rows[1].serviceAt).toBe("2026-12-06T13:00:00.000Z");
    expect(rows[2].serviceAt).toBe("2026-12-06T22:00:00.000Z");
  });
  it("não aceita datas e parâmetros inválidos",()=>{
    expect(()=>monthServiceDates(2026,13,p)).toThrow();
    expect(()=>parseOrderRules({...p,maxMonthlyAssignments:0})).toThrow(BadRequestException);
    expect(()=>parseOrderRules({...p,services:[p.services[0],p.services[0]]})).toThrow();
    expect(brasiliaInstant(2026,12,6,"10:00")).toBe("2026-12-06T13:00:00.000Z");
  });
  it("não atribui pessoa indisponível ou sem confirmação e mantém função vazia",()=>{
    const c=[{personId:"p1",displayName:"Pessoa QA",rosterId:"r1",roleLabel:"Dirigente",status:"PENDING" as const}];
    expect(chooseRoleCandidate("director","2026-12-06T13:00:00Z",c,[],new Set(),p,()=>true)).toBeNull();
    expect(buildServiceMoments(null,null,null,null,p)[6].responsible).toBe("A definir");
  });
  it("participações futuras não interferem no histórico anterior",()=>{
    const c=[{personId:"p1",displayName:"Pessoa QA",rosterId:"r1",roleLabel:"Dirigente",status:"CONFIRMED" as const}];
    const future=[{personId:"p1",serviceAt:"2027-01-31T13:00:00Z",role:"director"}];
    expect(chooseRoleCandidate("director","2026-12-03T23:00:00Z",c,future,new Set(),p,()=>true)?.personId).toBe("p1");
  });
  it("não repete diretor como pregador no mesmo culto nem supera teto mensal",()=>{
    const c=[{personId:"p1",displayName:"Pessoa QA",rosterId:"r1",roleLabel:"Dirigente e Pregador",status:"CONFIRMED" as const}];
    expect(chooseRoleCandidate("preacher","2026-12-06T13:00:00Z",c,[],new Set(["p1"]),p,()=>true)).toBeNull();
    const history=[{personId:"p1",serviceAt:"2026-12-01T13:00:00Z",role:"director"},{personId:"p1",serviceAt:"2026-12-03T13:00:00Z",role:"director"}];
    expect(chooseRoleCandidate("director","2026-12-20T13:00:00Z",c,history,new Set(),p,()=>true)).toBeNull();
  });
  it("conta o teto no mês de Brasília mesmo quando o instante UTC cai no mês seguinte", () => {
    const late = brasiliaInstant(2027, 1, 31, "22:00");
    expect(late.startsWith("2027-02-01")).toBe(true);
    const person = { personId: "p1", displayName: "Pessoa QA", rosterId: "r1", roleLabel: "Dirigente", status: "CONFIRMED" as const };
    const history = [
      { personId: "p1", serviceAt: brasiliaInstant(2027, 1, 3, "10:00"), role: "director" },
      { personId: "p1", serviceAt: brasiliaInstant(2027, 1, 17, "10:00"), role: "director" },
    ];
    expect(chooseRoleCandidate("director", late, [person], history, new Set(), { ...p, minIntervalDays: 0 }, () => true)).toBeNull();
  });
  it("prioriza confirmação operacional e bloqueia diretório quando a regra exige escala", () => {
    const people = [
      { personId: "pastora", displayName: "Pastora QA", rosterId: "directory", roleLabel: "Pregador", status: "PENDING" as const },
      { personId: "p_confirmado", displayName: "Pastor escalado", rosterId: "roster1", roleLabel: "Pregador", status: "CONFIRMED" as const },
    ];
    const target = "2026-12-06T22:00:00Z";
    expect(chooseRoleCandidate("preacher", target, people, [], new Set(), p, () => true)?.personId).toBe("p_confirmado");
    expect(chooseRoleCandidate("preacher", target, people, [], new Set(),
      { ...p, requireConfirmedRoster: false }, () => true)?.personId).toBe("p_confirmado");
    expect(chooseRoleCandidate("preacher", target, [people[0]], [], new Set(), p, () => true)).toBeNull();
    expect(chooseRoleCandidate("preacher", target, [people[0]], [], new Set(),
      { ...p, requireConfirmedRoster: false }, () => true)?.personId).toBe("pastora");
  });

  it("guarda tags da OC sem conceder acesso de pastor a uma pessoa", () => {
    const parsed = parseOrderRules({ ...p, teamMembers: [
      { personId: "p-media", roles: ["media", "instrumental"] },
      { personId: "p-pastor", roles: ["pastor", "prayer"] },
    ] });
    expect(parsed.teamMembers).toHaveLength(2);
    expect(parsed.teamMembers?.[0].roles).toEqual(["media", "instrumental"]);
    expect(parseOrderRules({ ...p, teamMembers: undefined }).teamMembers).toEqual([]);
    expect(() => parseOrderRules({ ...p, teamMembers: [
      { personId: "p1", roles: ["media"] }, { personId: "p1", roles: ["media"] },
    ] })).toThrow(BadRequestException);
    expect(() => parseOrderRules({ ...p, teamMembers: [
      { personId: "p1", roles: ["platform_admin"] },
    ] })).toThrow(BadRequestException);
  });
  it("preenche mídia e oração quando há participantes confirmados e elegíveis", () => {
    const target = "2026-12-06T13:00:00Z";
    const media = {personId: "m1", displayName: "Responsável Mídia", rosterId: "roster1", roleLabel: "Equipe de Mídia", status: "CONFIRMED" as const};
    const prayer = {personId: "p2", displayName: "Intercessão", rosterId: "roster1", roleLabel: "Oração e bênção", status: "CONFIRMED" as const};
    const m = chooseRoleCandidate("media", target, [media], [], new Set(), p, () => true);
    const o = chooseRoleCandidate("prayer", target, [prayer], [], new Set(), p, () => true);
    const moments = buildServiceMoments(null, null, null, null, p, { media: m, prayer: o });
    expect(moments[0].responsiblePersonId).toBe("m1");
    expect(moments[3].responsiblePersonId).toBe("m1");
    expect(moments[7].responsiblePersonId).toBe("p2");
  });

  it("reproduz os nove momentos de Riacho sem inventar pessoa", () => {
    const moments = buildServiceMoments(null, null, null, null, p);
    expect(moments.map(item => [item.title, item.minutes])).toEqual([
      ["Vídeo Prelúdio", 10],
      ["Louvor e Adoração", 25],
      ["Momento de Acolher", 5],
      ["IDB News", 5],
      ["Generosidade", 5],
      ["Ministério de Louvor / Generosidade", 5],
      ["Pregação e Ministração", 40],
      ["Oração pelas Famílias / Bênção Apostólica", 8],
      ["Instrumental de Despedida", 5],
    ]);
    expect(moments.every(item => item.responsible === "A definir" && item.responsiblePersonId === null)).toBe(true);
    expect(moments[1].microphone).toBe(RIACHO_MICROPHONES.minister);
    expect(moments[2].microphone).toBe(RIACHO_MICROPHONES.director);
    expect(moments[3].microphone).toBe(RIACHO_MICROPHONES.notices);
    expect(moments[4].microphone).toBe(RIACHO_MICROPHONES.notices);
    expect(moments[5].microphone).toBe(RIACHO_MICROPHONES.minister);
    expect(moments[6].microphone).toBe(RIACHO_MICROPHONES.preacher);
    expect(moments[7].microphone).toBe(RIACHO_MICROPHONES.preacher);
    expect(moments[0].equipment).toMatch(/intercessão/i);
    expect(moments[1].equipment).toMatch(/backstage/i);
    expect(moments[4].notes).toMatch(/ofertas, maquininhas e diaconia/i);
    expect(moments[6].equipment).toMatch(/cerimonial/i);
    expect(moments[8].equipment).toMatch(/estacionamento/i);
    expect(JSON.stringify(moments)).not.toMatch(/whatsapp|wa\.me|\+55/i);
  });

  it("separa o horário oficial do início do roteiro", () => {
    const items = buildServiceMoments(null, null, null, null, p);
    const morning = liturgySchedule("2026-12-06T13:00:00.000Z", items);
    expect(morning.officialAt).toBe("2026-12-06T13:00:00.000Z");
    expect(morning.liturgyStartsAt).toBe("2026-12-06T12:50:00.000Z");
    expect(morning.preludeBeforeOfficial).toBe(true);
    expect(liturgySchedule("2026-12-03T23:00:00.000Z", items).liturgyStartsAt).toBe("2026-12-03T23:00:00.000Z");
    expect(liturgySchedule("2026-12-06T22:00:00.000Z", items).liturgyStartsAt).toBe("2026-12-06T22:00:00.000Z");
  });

  it("usa o diretor no acolhimento e na generosidade e não coloca o ministro na despedida", () => {
    const director = { personId: "d1", displayName: "Direção QA", rosterId: "r", roleLabel: "Dirigente", status: "CONFIRMED" as const };
    const praise = { personId: "l1", displayName: "Louvor QA", rosterId: "r", roleLabel: "Louvor", status: "CONFIRMED" as const };
    const welcome = { personId: "w1", displayName: "Recepção QA", rosterId: "r", roleLabel: "Recepção", status: "CONFIRMED" as const };
    const moments = buildServiceMoments(director, null, praise, welcome, p);
    expect(moments[2].responsiblePersonId).toBe("d1");
    expect(moments[2].notes).toContain("Recepção QA");
    expect(moments[4].responsiblePersonId).toBe("d1");
    expect(moments[5].responsiblePersonId).toBe("l1");
    expect(moments[8].responsiblePersonId).toBeNull();
    const preacher = { personId: "g1", displayName: "Pregador QA", rosterId: "r", roleLabel: "Pregador", status: "CONFIRMED" as const };
    const blessed = buildServiceMoments(null, preacher, null, null, { ...p, blessing: "PREACHER" });
    expect(blessed[7]).toMatchObject({ responsiblePersonId: "g1", minutes: 8, microphone: RIACHO_MICROPHONES.preacher });
    const manual = buildServiceMoments(null, preacher, null, null, { ...p, blessing: "DESIGNATED" });
    expect(manual[7].responsiblePersonId).toBeNull();
    expect(manual[7].notes).toMatch(/manualmente/i);
  });

  it("monta o mapa pelos postos reais e oculta contato", () => {
    const posts = buildOperationalFloor([{
      locationName: "Templo QA",
      title: "Escala",
      ministry: { name: "Atmosfera" },
      module: { name: "Ofertas e Maquininhas" },
      slots: [{
        roleLabel: "Ofertas", sector: "Altar", zone: "Frente", side: null,
        assignments: [{ status: "CONFIRMED", person: { displayName: "Pessoa QA" } }],
      }, {
        roleLabel: "Mídia", sector: null, zone: "Cabine", side: null,
        assignments: [],
      }],
    }]);
    expect(posts.map(post => post.team)).toEqual(["ofertas", "midia"]);
    expect(posts[0]).toMatchObject({ name: "Pessoa QA", zone: "Frente", sector: "Altar", position: "Ofertas", location: "Templo QA", status: "CONFIRMED" });
    expect(posts[1]).toMatchObject({ name: "A definir", status: "VAGO", zone: "Cabine" });
    expect(sanitizePublicLiturgyText("Avisar no WhatsApp https://wa.me/5561999998888")).not.toMatch(/wa\.me|99999|whatsapp/i);
    expect(JSON.stringify(posts)).not.toMatch(/whatsapp|telefone|\+55/i);
  });

  it("continua o rodízio por pessoa e registra exceção sem nome fixo", () => {
    const experienced = { personId: "id-aaa", displayName: "Ana", rosterId: "r1", roleLabel: "Dirigente", status: "CONFIRMED" as const };
    const fresh = { ...experienced, personId: "id-zzz", displayName: "Bia" };
    const prior = [1, 2, 3].map((day) => ({ personId: "id-aaa", serviceAt: brasiliaInstant(2026, 10, day, "10:00"), role: "director" }));
    const open = { ...p, minIntervalDays: 0, maxMonthlyAssignments: 8 };
    expect(chooseRoleCandidate("director", "2026-12-03T23:00:00.000Z", [experienced, fresh], prior, new Set(), open, () => true)?.personId).toBe("id-zzz");
    const rules = parseOrderRules({ ...p, exceptions: [{ serviceAt: "2026-12-03", kind: "SKIP", note: "Congresso fora do templo" }] });
    expect(exceptionFor(rules, "2026-12-03T23:00:00.000Z")?.kind).toBe("SKIP");
    expect(() => parseOrderRules({ ...p, exceptions: [{ serviceAt: "2026-12-03", kind: "SPECIAL", note: "Bispo Fulano" }] })).toThrow(BadRequestException);
  });
});
