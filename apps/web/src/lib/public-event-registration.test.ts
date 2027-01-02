import { describe, expect, it } from "vitest";
import { ApiRequestError } from "./api";
import {
  availableEventLots, eventAuthHref, loadEventRegistration, mercadoPagoCheckoutLink, parseRegistrationCatalog,
  REGISTRATION_INVALID_TITLE, REGISTRATION_TIMEOUT_TITLE, registerForEvent, registrationFailureMessage, registrationSlug,
  validRegistrationCode,
} from "./public-event-registration";
import { authenticatedLanding } from "./auth-destination";
import type { LoginResult } from "./api";

describe("inscrição pública", () => {
  it("omite lotes pagos simulados e mantém o Pix da igreja e a inscrição gratuita", () => {
    const catalog = parseRegistrationCatalog({
      id: "event", name: "Encontro", slug: "encontro", startsAt: "2026-11-20T19:00:00.000Z",
      modalities: [{ id: "individual", name: "Individual", minPartySize: 1, maxPartySize: 1 }],
      lots: [
        { id: "mock", name: "Simulado", priceCents: 2000, paymentMode: "MOCK_ONLY" },
        { id: "pix", name: "Pix", priceCents: 2000, paymentMode: "CHURCH_PIX", remaining: 1 },
        { id: "free", name: "Gratuito", priceCents: 0, modalityId: "outro" },
      ],
    });
    expect(catalog?.lots.map(lot => lot.id)).toEqual(["pix", "free"]);
    expect(availableEventLots(catalog!.lots, "individual", 1).map(lot => lot.id)).toEqual(["pix"]);
    expect(availableEventLots(catalog!.lots, "individual", 2)).toEqual([]);
  });


  it("aceita checkout oficial do Mercado Pago e só solicita ingressos individuais quando a API oferece esse recurso", () => {
    expect(mercadoPagoCheckoutLink("https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=teste"))
      .toBe("https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=teste");
    for (const link of ["http://www.mercadopago.com.br", "https://www.mercadopago.com.br.example.test", "https://teste@example.test/mercadopago.com.br"]) {
      expect(mercadoPagoCheckoutLink(link)).toBeNull();
    }
    const data = {
      id: "event", name: "Encontro", slug: "encontro", startsAt: "2026-11-20T19:00:00.000Z",
      lots: [{ id: "mp", name: "Mercado Pago", priceCents: 2000, paymentMode: "MERCADO_PAGO" }],
    };
    expect(parseRegistrationCatalog(data)?.participantTickets).toBe(false);
    const catalog = parseRegistrationCatalog({ ...data, ticketPolicy: "PARTICIPANT" });
    expect(catalog?.participantTickets).toBe(true);
    expect(catalog?.lots[0]?.paymentMode).toBe("MERCADO_PAGO");
  });

  it("exige sessão antes de enviar a inscrição", async () => {
    await expect(registerForEvent("encontro", {
      displayName: "Pessoa Teste", notificationEmail: "teste@example.test",
      modalityId: "individual", lotId: "lote", partySize: 1, isMinor: false,
    }, "")).rejects.toThrow("Entre na sua conta");
  });

  it("retoma o mesmo evento para membro ou convidado e rejeita destinos externos", () => {
    const account = (roleCode: string) => ({ grants: [{ roleCode }] } as LoginResult["user"]);
    expect(eventAuthHref("/login/", "culto-da-familia")).toBe("/login/?evento=culto-da-familia");
    expect(eventAuthHref("/cadastro/", "culto-da-familia")).toBe("/cadastro/?evento=culto-da-familia");
    for (const path of ["/login/", "/cadastro/", "/recuperar-senha/"] as const) {
      expect(eventAuthHref(path, null, "qa-legado-6")).toBe(path + "?grupo=qa-legado-6");
      expect(eventAuthHref(path, null, "../admin")).toBe(path);
      expect(eventAuthHref(path, "culto-da-familia", "qa-legado-6")).toBe(path + "?evento=culto-da-familia");
    }
    expect(authenticatedLanding(account("MEMBRO"), "culto-da-familia")).toBe("/eventos/inscricao/?evento=culto-da-familia");
    expect(authenticatedLanding(account("CONVIDADO"), "culto-da-familia")).toBe("/eventos/inscricao/?evento=culto-da-familia");
    expect(authenticatedLanding(account("CONVIDADO"), "//example.test")).toBe("/app/convidado/");
    expect(authenticatedLanding(account("PLATFORM_ADMIN"), "culto-da-familia"))
      .toBe("/eventos/inscricao/?evento=culto-da-familia");
    expect(authenticatedLanding(account("MEMBRO"), null, "qa-legado-6")).toBe("/app/#grupo-qa-legado-6");
    expect(authenticatedLanding(account("CONVIDADO"), null, "qa-legado-6")).toBe("/app/convidado/#grupo-qa-legado-6");
    expect(authenticatedLanding(account("EDITOR_SITE"), null, "qa-legado-6")).toBe("/app/#grupo-qa-legado-6");
    expect(authenticatedLanding(account("CONVIDADO"), null, "../admin")).toBe("/app/convidado/");
    expect(authenticatedLanding(account("MEMBRO"), "culto-da-familia", "qa-legado-6"))
      .toBe("/eventos/inscricao/?evento=culto-da-familia");
    expect(authenticatedLanding(account("MEMBRO"), null, null, "kids")).toBe("/app/vida/?secao=kids");
    expect(authenticatedLanding(account("CONVIDADO"), null, null, "contribuir")).toBe("/app/vida/?secao=contribuir");
    expect(authenticatedLanding(account("MEMBRO"), null, null, "../admin")).toBe("/app/");
    expect(authenticatedLanding(account("MEMBRO"), "culto-da-familia", null, "kids"))
      .toBe("/eventos/inscricao/?evento=culto-da-familia");
    expect(authenticatedLanding(account("MEMBRO"), null, null, null, "/excluir-conta/")).toBe("/excluir-conta/");
    expect(authenticatedLanding(account("MEMBRO"), null, null, null, "https://example.test")).toBe("/app/");
  });

  it("não consulta a rede quando a URL não traz um evento publicável", async () => {
    expect(registrationSlug(null)).toEqual({ kind: "missing", slug: "" });
    expect(registrationSlug("")).toEqual({ kind: "missing", slug: "" });
    expect(registrationSlug("   ")).toEqual({ kind: "missing", slug: "" });
    expect(registrationSlug("Evento")).toEqual({ kind: "invalid", slug: "Evento" });
    expect(registrationSlug("../admin")).toEqual({ kind: "invalid", slug: "../admin" });
    expect(registrationSlug("culto-da-familia")).toEqual({ kind: "ready", slug: "culto-da-familia" });
    for (const slug of ["", "Evento", "a", "evento com espaço"]) {
      const pending = loadEventRegistration(slug);
      const result = await Promise.race([
        pending.then(value => value ?? "vazio"),
        new Promise(resolve => setTimeout(() => resolve("pendente"), 50)),
      ]);
      expect(result).toBe("vazio");
    }
  });

  it("separa tempo esgotado de evento inexistente", () => {
    expect(registrationFailureMessage(new ApiRequestError("estourou", null, "timeout"))).toBe(REGISTRATION_TIMEOUT_TITLE);
    expect(registrationFailureMessage(new ApiRequestError("sem rede", null, "network"))).toContain("Tente novamente");
    expect(registrationFailureMessage(new ApiRequestError("ausente", 404, "http"))).toBe(REGISTRATION_INVALID_TITLE);
    expect(registrationFailureMessage(new ApiRequestError("sessão", 401, "unauthorized"))).toContain("Entre novamente");
  });

  it("aceita somente o código opaco do ingresso no leitor", () => {
    expect(validRegistrationCode("b".repeat(32))).toBe(true);
    expect(validRegistrationCode("https://example.test")).toBe(false);
    expect(validRegistrationCode("b".repeat(33))).toBe(false);
  });
});
