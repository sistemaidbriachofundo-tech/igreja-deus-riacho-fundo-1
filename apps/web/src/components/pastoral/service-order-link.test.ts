import { describe, expect, it } from "vitest";
import { cultoLinkTarget } from "./service-order-link";

describe("link de leitura da ordem de culto", () => {
  it("aceita o identificador opaco e recusa caminho ou valor ambíguo", () => {
    expect(cultoLinkTarget("?culto=culto_ficticio_01")).toBe("culto_ficticio_01");
    expect(cultoLinkTarget("culto=ordem-demo-2027")).toBe("ordem-demo-2027");
    expect(cultoLinkTarget("?culto=../service-orders")).toBeNull();
    expect(cultoLinkTarget("?culto=curto")).toBeNull();
    expect(cultoLinkTarget("?culto=")).toBeNull();
    expect(cultoLinkTarget("?outro=culto_ficticio_01")).toBeNull();
  });
});
