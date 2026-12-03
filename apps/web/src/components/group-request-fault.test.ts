import { describe, expect, it } from "vitest";
import { ApiRequestError } from "../lib/api";
import { groupRequestFault } from "./GroupRequests";

describe("pedido de grupo com cadastro inativo", () => {
  it("mostra a reativação da secretaria quando a API responde 403", () => {
    const error = new ApiRequestError(JSON.stringify({
      statusCode: 403,
      message: "O cadastro precisa estar ativo na congregação. A secretaria reativa o cadastro sem transformar o convidado em membro e sem abrir a área restrita.",
      error: "Forbidden",
    }), 403, "forbidden");
    expect(groupRequestFault(error)).toContain("secretaria reativa");
    expect(groupRequestFault(error)).toContain("sem transformar o convidado em membro");
    expect(groupRequestFault(error)).not.toContain("não tem autorização");
  });

  it("não amplia o papel quando a pessoa do pedido está inativa", () => {
    const error = new ApiRequestError(JSON.stringify({
      statusCode: 409,
      message: "O cadastro desta pessoa está inativo. A secretaria reativa sem ampliar o papel.",
    }), 409, "http");
    expect(groupRequestFault(error)).toBe("O cadastro desta pessoa está inativo. A secretaria reativa sem ampliar o papel.");
  });
});
