import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { RoleCode } from "@idbrf/shared";
import { ROLES_KEY } from "../auth.constants";
import { SYSTEM_FUNCTION_KEY, type SystemFunctionAccess } from "../decorators/roles.decorator";
import type { AuthUser } from "../types/auth-user";

/**
 * Exige que o usuário autenticado tenha ao menos um dos papéis.
 * Sem @Roles() na rota, a rota segue (JWT e a matriz A3 decidem).
 * Sem usuário: 401. Papel ausente: 403.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RoleCode[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;
    if (!user) {
      throw new UnauthorizedException("Autenticação necessária");
    }

    const codes = new Set(user.grants.map((g) => g.roleCode));
    let allowed = required.some((role) => codes.has(role));
    const access = this.reflector.getAllAndOverride<SystemFunctionAccess | undefined>(
      SYSTEM_FUNCTION_KEY, [context.getHandler(), context.getClass()],
    );
    const functions = user.systemFunctions;
    if (access && functions) {
      const granted = access === "events" || access === "connection"
        ? functions[access]
        : functions.service_order[access.slice("service_order.".length) as keyof typeof functions.service_order];
      if (access === "events") {
        // A configuração substitui os perfis padrão da gestão de eventos.
        allowed = granted || (required.includes("TESOURARIA") && user.grants.some(grant =>
          grant.roleCode === "TESOURARIA" && !grant.ministryId &&
          (!grant.churchId || grant.churchId === functions.churchId) &&
          (!grant.organizationId || grant.organizationId === functions.organizationId)));
      } else {
        allowed = allowed || granted;
      }
    }
    if (!allowed) {
      throw new ForbiddenException("Papel insuficiente");
    }
    return true;
  }
}
