import { BadRequestException } from "@nestjs/common";
import { assertChurchLifeConfig, defaultChurchLifeConfig, parseChurchLifeConfig, readChurchLifeConfig } from "./church-life-config";

describe("regras da vida da igreja", () => {
  it("usa o padrão da congregação quando ainda não há publicação", async () => {
    const loaded = await readChurchLifeConfig({}, { organizationId: "org", churchId: "church" });
    expect(loaded.revision).toBeNull();
    expect(loaded.config.welcomeTitle).toBe(defaultChurchLifeConfig().welcomeTitle);
    expect(loaded.config.contribution).toBe(true);
  });

  it("aplica o que a administração publicou e ignora texto inválido", () => {
    const parsed = parseChurchLifeConfig({
      communication: false,
      welcomeTitle: "  Casa aberta  ",
      liveFallbackUrl: "http://inseguro.example",
      contributionKinds: ["Oferta", ""],
      usageSteps: [{ title: "Entrar", body: "Use a sua conta." }, { title: "" }],
    });
    expect(parsed.communication).toBe(false);
    expect(parsed.welcomeTitle).toBe("Casa aberta");
    expect(parsed.liveFallbackUrl).toBe(defaultChurchLifeConfig().liveFallbackUrl);
    expect(parsed.contributionKinds).toEqual(["Oferta"]);
    expect(parsed.usageSteps).toEqual([{ title: "Entrar", body: "Use a sua conta." }]);
  });

  it("recusa regra incompleta na publicação", () => {
    expect(() => assertChurchLifeConfig({ communication: true })).toThrow(BadRequestException);
    const valid = assertChurchLifeConfig(defaultChurchLifeConfig());
    expect(valid.kidsRequireGuardian).toBe(true);
  });
});
