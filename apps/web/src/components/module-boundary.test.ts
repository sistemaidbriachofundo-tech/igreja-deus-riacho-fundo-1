import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERSONA_AREAS, shellAreasForRoles } from "../lib/persona-navigation";

const root = join(__dirname);
const read = (path: string) => readFileSync(join(root, path), "utf8");
const shell = read("AppShell.tsx");
const secretaryPage = read("../app/app/secretaria/page.tsx");
const peoplePage = read("../app/app/secretaria/pessoas/page.tsx");
const admissionsPage = read("../app/app/secretaria/admissoes/page.tsx");
const birthdaysPage = read("../app/app/secretaria/aniversariantes/page.tsx");
const mapPage = read("../app/app/secretaria/pessoas/mapa/page.tsx");
const cardsPage = read("../app/app/membros/carteirinha/page.tsx");
const connectionPage = read("../app/app/conexao/page.tsx");
const connection = read("ConnectionDesk.tsx");
const connectionStyles = read("connection-desk.module.css");
const secretaryStyles = read("secretaria/secretary-dashboard.module.css");
const phaseStyles = read("hml-phase-one.module.css");
const journey = read("JourneyOperations.tsx");
const workspace = read("HmlPhaseOne.tsx");

describe("Secretaria e Conexão permanecem módulos distintos", () => {
  it("registra o menu real da Secretaria no shell", () => {
    expect(shell).toContain('secretarySection?: "resumo" | "pessoas" | "admissoes" | "aniversariantes" | "mapa"');
    expect(shell).toContain('{ key: "pessoas", title: "Pessoas", href: "/app/secretaria/pessoas/"');
    expect(shell).toContain('{ key: "mapa", title: "Mapa da Membresia", href: "/app/secretaria/pessoas/mapa/"');
    expect(shell).toContain('{ key: "admissoes", title: "Admissões", href: "/app/secretaria/admissoes/"');
    expect(shell).toContain('{ key: "aniversariantes", title: "Aniversariantes", href: "/app/secretaria/aniversariantes/"');
    expect(shell).toContain('title: "Carteirinhas", href: credentialMenu.href');
    expect(shell).not.toContain("Gerenciar trilhas");
    expect(shell).not.toContain("Matricular");
  });

  it("mantém Conexão e Trilhas na rota própria, com as seções que já existem", () => {
    const area = PERSONA_AREAS.find(item => item.key === "conexao");
    expect(area).toMatchObject({ href: "/app/conexao/", label: "Conexão e Trilhas" });
    expect(shell).toContain('{ title: "Trilha da Conexão", id: "trilha"');
    expect(shell).toContain('{ title: "Grupos de Amizade", id: "grupos"');
    expect(shell).toContain('{ title: "Pedidos de entrada", id: "pedidos"');
    expect(connectionPage).toContain("ConnectionDesk");
    expect(connection).toContain('active="conexao"');
    expect(connection).not.toContain('active="secretaria"');
  });

  it("deixa Grupos de Amizade nas áreas próprias e no portal", () => {
    expect(PERSONA_AREAS.find(item => item.key === "grupos-amizade")).toMatchObject({
      href: "/app/#grupos-de-amizade",
      surface: "member",
    });
    expect(PERSONA_AREAS.find(item => item.key === "grupos-convidado")).toMatchObject({
      href: "/app/convidado/#grupos-de-amizade",
      surface: "guest",
    });
    expect(shellAreasForRoles(["MEMBRO"]).some(item => item.key === "grupos-amizade")).toBe(true);
    expect(shellAreasForRoles(["MEMBRO"]).some(item => item.key === "secretaria" || item.key === "conexao")).toBe(false);
  });

  it("não leva ações da Conexão para as rotas da Secretaria", () => {
    for (const source of [secretaryPage, peoplePage, admissionsPage, birthdaysPage, mapPage, cardsPage, workspace]) {
      expect(source).not.toContain("ConnectionDesk");
      expect(source).not.toContain("Gerenciar trilhas");
      expect(source).not.toContain("Matricular");
      expect(source).not.toContain("Cadastrar discipulador");
      expect(source).not.toContain("Novo grupo");
    }
    expect(workspace).toContain("Visão geral");
    expect(workspace).toContain("Pessoas");
    expect(workspace).toContain("Admissões");
    expect(workspace).toContain("Carteirinhas");
    expect(workspace).toContain("Cadastrar pessoa");
    expect(workspace).toContain("Iniciar admissão");
    expect(journey).toContain("Matricular");
    expect(journey).toContain("Cadastrar discipulador");
    expect(connection).toContain("Novo grupo");
    expect(connection).toContain("canLeadGroups");
  });

  it("não abre a Conexão para quem não opera a congregação", () => {
    expect(shellAreasForRoles(["SECRETARIA"]).some(item => item.key === "conexao")).toBe(true);
    expect(shellAreasForRoles(["SECRETARIA"]).some(item => item.key === "secretaria")).toBe(true);
    expect(shellAreasForRoles(["TESOURARIA"]).some(item => item.key === "conexao")).toBe(false);
    expect(shellAreasForRoles(["CONVIDADO"]).some(item => item.key === "conexao")).toBe(false);
    expect(connection).toContain('role === "PASTOR" || role === "PLATFORM_ADMIN" || role === "LIDER_MINISTERIO"');
    expect(connection).not.toMatch(/canLeadGroups[\s\S]{0,80}SECRETARIA/);
  });

  it("aplica a densidade aprovada sem recriar as telas", () => {
    expect(connection).toContain('id="trilha"');
    expect(connection).toContain('id="grupos"');
    expect(connection).toContain('id="pedidos"');
    expect(connection).not.toContain("Atenção da secretaria");
    expect(connectionStyles).toContain(".section[hidden]");
    expect(connectionStyles).toContain(".crmSplit");
    expect(connectionStyles).toContain(".viewSwitch button[aria-selected=\"true\"]");
    expect(secretaryStyles).toContain("font-size:23px");
    expect(secretaryStyles).toContain("font:700 18px/1.25");
    expect(secretaryStyles).toContain("#184f43");
    expect(phaseStyles).toContain("font: 500 14px/1.4");
    expect(phaseStyles).toContain("border-bottom-color: #171717");
    expect(phaseStyles).toContain("gap: 23px");
  });
});
