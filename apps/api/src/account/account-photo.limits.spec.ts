jest.mock("sharp", () => {
  const chain = {
    rotate() { return chain; },
    resize() { return chain; },
    jpeg() { return chain; },
    async toBuffer() {
      return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200 * 1024, 9)]);
    },
  };
  function sharpFn() {
    return chain;
  }
  return sharpFn;
});

import { normalizeProfilePhoto } from "./account-photo";

describe("limite da foto de perfil", () => {
  it("desiste quando o JPEG continua maior que a ficha", async () => {
    const source = Buffer.alloc(16, 0);
    source[0] = 0xff;
    source[1] = 0xd8;
    source[2] = 0xff;
    await expect(normalizeProfilePhoto(source)).rejects.toMatchObject({
      response: { code: "ACCOUNT_PHOTO_TOO_LARGE" },
    });
  });
});
