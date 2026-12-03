import "reflect-metadata";
import { ROLE_CODES } from "@idbrf/shared";
import { ROLES_KEY } from "../auth/auth.constants";
import { DiscipleshipController } from "./discipleship.controller";

const LEAD = [ROLE_CODES.PASTOR, ROLE_CODES.LIDER_MINISTERIO, ROLE_CODES.PLATFORM_ADMIN];
const READ = [...LEAD, ROLE_CODES.SECRETARIA];

describe("RBAC da trilha permanece o da revisão", () => {
  const proto = DiscipleshipController.prototype;

  it("secretaria matricula e atribui discipulador; liderança configura etapa e cadastro", () => {
    expect(Reflect.getMetadata(ROLES_KEY, proto.enroll)).toEqual(READ);
    expect(Reflect.getMetadata(ROLES_KEY, proto.updateEnrollmentStatus)).toEqual(READ);
    expect(Reflect.getMetadata(ROLES_KEY, proto.updateMentor)).toEqual(READ);
    expect(Reflect.getMetadata(ROLES_KEY, proto.listMentors)).toEqual(READ);
    expect(Reflect.getMetadata(ROLES_KEY, proto.registerMentor)).toEqual(LEAD);
    expect(Reflect.getMetadata(ROLES_KEY, proto.createStage)).toEqual(LEAD);
    expect(Reflect.getMetadata(ROLES_KEY, proto.editStage)).toEqual(LEAD);
    expect(Reflect.getMetadata(ROLES_KEY, proto.recordProgress)).toEqual(LEAD);
    expect(Reflect.getMetadata(ROLES_KEY, proto.registerMentor)).not.toContain(ROLE_CODES.SECRETARIA);
    expect(Reflect.getMetadata(ROLES_KEY, proto.createStage)).not.toContain(ROLE_CODES.SECRETARIA);
  });
});
