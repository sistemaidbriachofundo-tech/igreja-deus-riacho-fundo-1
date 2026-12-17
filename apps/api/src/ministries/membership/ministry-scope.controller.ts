import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ROLE_CODES } from "@idbrf/shared";
import { IsIn, IsString, MinLength } from "class-validator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import type { AuthUser } from "../../auth/types/auth-user";
import { MinistryMembershipGateService } from "./ministry-membership-gate.service";

class ConvertInterestBody {
  @IsString()
  @MinLength(1)
  volunteerInterestId!: string;
}

class AdmitMemberBody {
  @IsString()
  @MinLength(1)
  personId!: string;

  @IsString()
  @IsIn(["LIDER", "COORDENADOR", "INTEGRANTE", "APOIO"])
  role!: string;
}

class UpdateMemberRoleBody {
  @IsString()
  @IsIn(["LIDER", "COORDENADOR", "INTEGRANTE", "APOIO"])
  role!: string;
}

const SCOPE_ROLES = [
  ROLE_CODES.SECRETARIA,
  ROLE_CODES.PASTOR,
  ROLE_CODES.LIDER_MINISTERIO,
  ROLE_CODES.PLATFORM_ADMIN,
] as const;

@Controller("ministry-scope")
@Roles(...SCOPE_ROLES)
export class MinistryScopeController {
  constructor(private readonly gate: MinistryMembershipGateService) {}

  @Get(":ministryId/formal-memberships")
  memberships(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
  ) {
    return this.gate.readMemberships(user, ministryId);
  }

  @Get(":ministryId/formal-memberships/:membershipId/person")
  person(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Param("membershipId") membershipId: string,
  ) {
    return this.gate.readPerson(user, ministryId, membershipId);
  }

  @Post(":ministryId/formal-memberships")
  @HttpCode(201)
  admit(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Body() body: AdmitMemberBody,
  ) {
    return this.gate.admit(user, ministryId, body.personId, body.role);
  }

  @Patch(":ministryId/formal-memberships/:membershipId/role")
  updateMembershipRole(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Param("membershipId") membershipId: string,
    @Body() body: UpdateMemberRoleBody,
  ) {
    return this.gate.updateMembershipRole(user, ministryId, membershipId, body.role);
  }

  @Post(":ministryId/formal-memberships/from-interest")
  @HttpCode(201)
  convert(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Body() body: ConvertInterestBody,
  ) {
    return this.gate.convertInterest(user, ministryId, body.volunteerInterestId);
  }

  @Post(":ministryId/formal-memberships/:membershipId/end")
  end(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Param("membershipId") membershipId: string,
  ) {
    return this.gate.endMembership(user, ministryId, membershipId);
  }

  @Get(":ministryId/agenda")
  agenda(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
  ) {
    return this.gate.readAgenda(user, ministryId);
  }

  @Get(":ministryId/requests")
  requests(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
  ) {
    return this.gate.readRequests(user, ministryId);
  }

  @Get(":ministryId/cost-center-balance")
  @Roles(ROLE_CODES.LIDER_MINISTERIO, ROLE_CODES.PLATFORM_ADMIN, ROLE_CODES.TESOURARIA)
  balance(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
  ) {
    return this.gate.readCostCenterBalance(user, ministryId);
  }

  @Get(":ministryId/financial-summary")
  @Roles(ROLE_CODES.LIDER_MINISTERIO, ROLE_CODES.PLATFORM_ADMIN, ROLE_CODES.TESOURARIA)
  summary(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.gate.readFinancialSummary(user, ministryId, { from, to });
  }

  @Get(":ministryId/financial-entries")
  @Roles(ROLE_CODES.LIDER_MINISTERIO, ROLE_CODES.PLATFORM_ADMIN, ROLE_CODES.TESOURARIA)
  entries(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.gate.readFinancialEntries(user, ministryId, { from, to });
  }
}

/** Contrato histórico #85. O mesmo portão da visão do líder, sem o livro geral. */
@Controller("ministries")
export class MinistryFinanceController {
  constructor(private readonly gate: MinistryMembershipGateService) {}

  @Get(":ministryId/financial-summary")
  @Roles(ROLE_CODES.LIDER_MINISTERIO, ROLE_CODES.PLATFORM_ADMIN, ROLE_CODES.TESOURARIA)
  summary(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.gate.readFinancialSummary(user, ministryId, { from, to });
  }

  @Get(":ministryId/financial-entries")
  @Roles(ROLE_CODES.LIDER_MINISTERIO, ROLE_CODES.PLATFORM_ADMIN, ROLE_CODES.TESOURARIA)
  entries(
    @CurrentUser() user: AuthUser,
    @Param("ministryId") ministryId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.gate.readFinancialEntries(user, ministryId, { from, to });
  }
}
