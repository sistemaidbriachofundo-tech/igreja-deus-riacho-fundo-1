import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, UnauthorizedException } from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user";
import { ChurchOrganizationService } from "./church-organization.service";

function requireUser(user: AuthUser | undefined): AuthUser {
  if (!user) throw new UnauthorizedException("Autenticação necessária");
  return user;
}

const INTERNAL = ["PLATFORM_ADMIN", "SECRETARIA", "PASTOR", "TESOURARIA", "LIDER_MINISTERIO", "EDITOR_SITE", "PUBLICADOR_SITE", "MEMBRO"] as const;

@Controller("church-organization")
export class ChurchOrganizationController {
  constructor(private readonly organization: ChurchOrganizationService) {}

  @Roles("PLATFORM_ADMIN")
  @Header("Cache-Control", "private, no-store")
  @Get()
  overview(@CurrentUser() user?: AuthUser) {
    return this.organization.overview(requireUser(user));
  }

  @Roles("PLATFORM_ADMIN")
  @Put()
  save(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.saveConfig(requireUser(user), body);
  }

  @Roles(...INTERNAL)
  @Header("Cache-Control", "private, no-store")
  @Get("me")
  me(@CurrentUser() user?: AuthUser) {
    return this.organization.myAccess(requireUser(user));
  }

  @Roles(...INTERNAL)
  @Header("Cache-Control", "private, no-store")
  @Get("people")
  people(@Query("q") query = "", @CurrentUser() user?: AuthUser) {
    return this.organization.searchPeople(requireUser(user), query);
  }

  @Roles("PLATFORM_ADMIN")
  @Post("initialize")
  initialize(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.initialize(requireUser(user), body);
  }

  @Roles("PLATFORM_ADMIN")
  @Post("modules")
  createModule(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.createModule(requireUser(user), body);
  }

  @Roles(...INTERNAL)
  @Header("Cache-Control", "private, no-store")
  @Get("modules/:moduleId")
  detail(@Param("moduleId") moduleId: string, @Query("month") month?: string, @CurrentUser() user?: AuthUser) {
    return this.organization.moduleDetail(requireUser(user), moduleId, month);
  }

  @Roles(...INTERNAL)
  @Put("modules/:moduleId")
  saveModule(@Param("moduleId") moduleId: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.saveModule(requireUser(user), moduleId, body);
  }

  @Roles(...INTERNAL)
  @Put("modules/:moduleId/leaders")
  leaders(@Param("moduleId") moduleId: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.setModuleLeaders(requireUser(user), moduleId, body);
  }

  @Roles(...INTERNAL)
  @HttpCode(200)
  @Post("modules/:moduleId/members")
  members(@Param("moduleId") moduleId: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.changeMember(requireUser(user), moduleId, body);
  }

  @Roles(...INTERNAL)
  @HttpCode(200)
  @Post("modules/:moduleId/roster/preview")
  preview(@Param("moduleId") moduleId: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.preview(requireUser(user), moduleId, body);
  }

  @Roles(...INTERNAL)
  @HttpCode(200)
  @Post("modules/:moduleId/roster/save")
  saveRoster(@Param("moduleId") moduleId: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.saveRoster(requireUser(user), moduleId, body);
  }

  @Roles(...INTERNAL)
  @HttpCode(200)
  @Post("modules/:moduleId/roster/:rosterId/publish")
  publish(@Param("moduleId") moduleId: string, @Param("rosterId") rosterId: string, @CurrentUser() user?: AuthUser) {
    return this.organization.publishRoster(requireUser(user), moduleId, rosterId);
  }

  @Roles("PLATFORM_ADMIN", "PASTOR")
  @Header("Cache-Control", "private, no-store")
  @Get("service-order/delegation")
  delegation(@CurrentUser() user?: AuthUser) {
    return this.organization.serviceOrderDelegation(requireUser(user));
  }

  @Roles("PLATFORM_ADMIN", "PASTOR")
  @Put("service-order/delegation")
  setDelegation(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.organization.setServiceOrderDelegation(requireUser(user), body);
  }
}
