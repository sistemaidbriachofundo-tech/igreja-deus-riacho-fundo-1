import { SetMetadata } from "@nestjs/common";
import type { RoleCode } from "@idbrf/shared";
import { ROLES_KEY } from "../auth.constants";

/** Exige ao menos um dos papéis listados (RBAC). */
export const Roles = (...roles: RoleCode[]) => SetMetadata(ROLES_KEY, roles);

export const SYSTEM_FUNCTION_KEY = "systemFunctionAccess";
export type SystemFunctionAccess =
  | "events" | "connection"
  | "service_order.read" | "service_order.write" | "service_order.approve"
  | "service_order.publish" | "service_order.revise" | "service_order.configure";

/** Permite que a função configurada pela administração abra somente esta rota. */
export const AllowSystemFunction = (access: SystemFunctionAccess) => SetMetadata(SYSTEM_FUNCTION_KEY, access);
