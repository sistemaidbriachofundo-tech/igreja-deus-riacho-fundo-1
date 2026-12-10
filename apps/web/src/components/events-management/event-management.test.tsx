import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

vi.mock("../AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { EventAgenda } from "./EventAgenda";
import { EventManagementView } from "./EventManagementJourney";
import { EventReceipt } from "./PublicEventRegistration";
import { EventPaymentField } from "./EventRegistrationDesk";
import { ReportsView } from "../reports/ManagementReports";

const noop = () => undefined;

describe("telas de eventos e relatórios", () => {
  it("abre a agenda em dezembro e deixa setembro só no histórico", () => {
    const html = renderToStaticMarkup(<EventAgenda
      today={new Date("2026-12-02T15:00:00.000Z")}
      selectedId=""
      onChoose={() => undefined}
      events={[
        { id: "set", name: "Conferência de setembro", status: "PUBLISHED", startsAt: "2026-09-12T15:00:00.000Z" },
        { id: "dez", name: "Culto de dezembro", status: "PUBLISHED", startsAt: "2026-12-06T19:00:00.000Z" },
      ]}
    />);
    expect(html).toContain("Dezembro de 2026");
    expect(html).toContain("Culto de dezembro");
    expect(html).toContain("1 evento encontrado");
    expect(html).not.toContain("Conferência de setembro");
    expect(html).toContain("Mostrar todos os meses");
  });

  it("não publica texto com e-mail e não mostra o menor", () => {
    const html = renderToStaticMarkup(<EventManagementView
      phase="ready"
      notice=""
      events={[{
        id: "e1", name: "Encontro", slug: "encontro", status: "DRAFT",
        description: "ana@example.test", locationText: "Salão", startsAt: "2026-12-01T19:00:00.000Z",
      }]}
      selected={{
        id: "e1", name: "Encontro", slug: "encontro", status: "PUBLISHED",
        description: "ana@example.test", locationText: "Salão", startsAt: "2026-12-01T19:00:00.000Z",
      }}
      creating={{ name: "", slug: "", description: "", locationText: "", startsAt: "" }}
      editing={{ name: "Encontro", slug: "encontro", description: "ana@example.test", locationText: "Salão", startsAt: "" }}
      registrations={[{
        id: "r1", status: "CONFIRMED", partySize: 1, isMinor: true,
        displayName: "", checkInCode: "", paymentStatus: "CONFIRMED_MOCK",
      }]}
      report={{
        counts: {
          registrations: 1, checkedIn: 0, participants: 1, presentParticipants: 0,
          minorsOmitted: 1, cancelled: 0, pendingPayment: 0, confirmedAwaitingPresence: 1,
        },
        rows: [],
      }}
      statusFilter="" from="" to="" participant="TESTE Participante" partySize={1}
      checkCode="" issuedCode="" busy={false}
      blockReason="Publicação bloqueada: revise nome, descrição ou local. O texto parece conter e-mail, telefone ou CPF."
      onCreating={noop} onEditing={noop} onCreate={noop} onSave={noop} onPublish={noop} onChoose={noop}
      onParticipant={noop} onPartySize={noop} onRegister={noop} onCheckCode={noop}
      onPresence={noop} onStatus={noop} onFrom={noop} onTo={noop} onReport={noop} onDownload={noop}
    />);
    expect(html).toContain("Publicação bloqueada");
    expect(html).toContain("Registro de menor omitido");
    expect(html).toContain("Menores omitidos");
    expect(html).toContain('href="#agenda-de-eventos"');
    expect(html).toContain("Cadastrar evento");
    expect(html).toContain("Calendário");
    expect(html).toContain("Lista");
    expect(html).toContain("Encontro");
    expect(html).not.toContain("TESTE Menor");
    expect(html).not.toContain("ana@example.test");
    expect(html).not.toContain("Registrar presença");
    expect(html).not.toMatch(/\bAPI\b|\bendpoint\b|\bdemo\b|501/);
    expect(html).not.toContain("Publicar evento neste ambiente");
  });

  it("seleciona uma conta cadastrada e mantém visível a conta vinculada indisponível", () => {
    const field = renderToStaticMarkup(<EventPaymentField
      accounts={[{ id: "a1", name: "Conta de eventos" }]} value="a1" onChange={noop} />);
    expect(field).toContain("Conta de recebimento");
    expect(field).toContain('value="a1" selected=""');
    expect(field).toContain("Selecione a conta");
    const unavailable = renderToStaticMarkup(<EventPaymentField
      accounts={[]} value="a2" onChange={noop} />);
    expect(unavailable).toContain("Conta vinculada indisponível");
    expect(unavailable).toContain("Procure a Tesouraria");
  });


  it("exibe cada ingresso confirmado e oculta os códigos quando a autorização foi revogada", () => {
    const first = "a".repeat(32);
    const second = "b".repeat(32);
    const receipt = {
      id: "reg", status: "CONFIRMED", guardianAuthStatus: "AUTHORIZED",
      tickets: [{ position: 1, code: first }, { position: 2, code: second }], paymentIntent: null,
    };
    const ready = renderToStaticMarkup(<EventReceipt receipt={receipt} memberToken="fixture" />);
    expect(ready).toContain(first);
    expect(ready).toContain(second);
    const revoked = renderToStaticMarkup(<EventReceipt receipt={{ ...receipt, guardianAuthStatus: "REVOKED" }} memberToken="fixture" />);
    expect(revoked).not.toContain(first);
    expect(revoked).not.toContain(second);
  });

  it("url direta do líder não abre inscrição nem pagamento", () => {
    const html = renderToStaticMarkup(<EventManagementView
      phase="ministry-scale" notice="" events={[]} selected={null}
      creating={{ name: "", slug: "", description: "", locationText: "", startsAt: "" }}
      editing={{ name: "", slug: "", description: "", locationText: "", startsAt: "" }}
      registrations={[{ id: "r1", status: "CONFIRMED", partySize: 1, isMinor: false, displayName: "Pessoa oculta", checkInCode: "ABCDEFGH12345678", paymentStatus: "PENDING" }]}
      report={null} statusFilter="" from="" to="" participant="" partySize={1}
      checkCode="" issuedCode="" busy={false} blockReason={null}
      onCreating={noop} onEditing={noop} onCreate={noop} onSave={noop} onPublish={noop} onChoose={noop}
      onParticipant={noop} onPartySize={noop} onRegister={noop} onCheckCode={noop}
      onPresence={noop} onStatus={noop} onFrom={noop} onTo={noop} onReport={noop} onDownload={noop}
    />);
    expect(html).toContain('data-event-admin="denied"');
    expect(html).toContain("Abrir escalas do ministério");
    expect(html).toContain("/app/ministerios/?aba=escalas");
    expect(html).not.toContain("Pessoa oculta");
    expect(html).not.toContain("ABCDEFGH12345678");
    expect(html).not.toContain("Cadastrar evento");
    expect(html).not.toContain("Confirmar pagamento");
  });

  it("estado sem homologação não finge contagem", () => {
    const html = renderToStaticMarkup(<EventManagementView
      phase="disabled" notice="" events={[]} selected={null}
      creating={{ name: "", slug: "", description: "", locationText: "", startsAt: "" }}
      editing={{ name: "", slug: "", description: "", locationText: "", startsAt: "" }}
      registrations={[]} report={null} statusFilter="" from="" to="" participant="" partySize={1}
      checkCode="" issuedCode="" busy={false} blockReason={null}
      onCreating={noop} onEditing={noop} onCreate={noop} onSave={noop} onPublish={noop} onChoose={noop}
      onParticipant={noop} onPartySize={noop} onRegister={noop} onCheckCode={noop}
      onPresence={noop} onStatus={noop} onFrom={noop} onTo={noop} onReport={noop} onDownload={noop}
    />);
    expect(html).toContain("O acesso à gestão de eventos está indisponível neste endereço.");
    expect(html).not.toContain("Inscrições");
  });

  it("relatório ministerial marca integrante formal como bloqueado e esconde 403", () => {
    const ready = renderToStaticMarkup(<ReportsView
      phase="ready" notice="" busy={false}
      membershipLines={[{ label: "Membresia ACTIVE", value: "2" }, { label: "Menores omitidos", value: "1" }]}
      ministryLines={[{ label: "Integrantes formais", value: "BLOCKED" }, { label: "Jovens · interesses OPEN", value: "2" }]}
      membershipNote="Nomes não saem neste relatório."
      ministryNote="O vínculo formal de integrante não tem tabela."
      onDownload={noop}
    />);
    expect(ready).toContain("BLOCKED");
    expect(ready).toContain("Menores omitidos");
    expect(ready).not.toContain("@");
    const denied = renderToStaticMarkup(<ReportsView
      phase="forbidden" notice="Seu perfil não tem autorização para estes relatórios." busy={false}
      membershipLines={[]} ministryLines={[]} membershipNote="" ministryNote="" onDownload={noop}
    />);
    expect(denied).toContain("não tem autorização");
    expect(denied).not.toContain("BLOCKED");
    expect(denied).not.toContain("Membresia ACTIVE");
  });
});
