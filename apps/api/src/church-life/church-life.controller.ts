import { Body, Controller, Get, Header, Param, Patch, Post, Put, UnauthorizedException } from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Public } from "../auth/decorators/public.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user";
import { ChurchLifeService } from "./church-life.service";

const LIFE = ["PLATFORM_ADMIN", "SECRETARIA", "PASTOR", "TESOURARIA", "LIDER_MINISTERIO", "EDITOR_SITE", "PUBLICADOR_SITE", "MEMBRO", "CONVIDADO"] as const;
const DESK = ["PLATFORM_ADMIN", "SECRETARIA", "PASTOR", "TESOURARIA", "EDITOR_SITE", "PUBLICADOR_SITE"] as const;

function requireUser(user: AuthUser | undefined): AuthUser {
  if (!user) throw new UnauthorizedException("Autenticação necessária");
  return user;
}

@Controller("church-life")
export class ChurchLifeController {
  constructor(private readonly life: ChurchLifeService) {}

  @Public()
  @Header("Cache-Control", "no-store")
  @Get("public")
  publicHub() {
    return this.life.publicHub();
  }

  @Roles(...LIFE)
  @Header("Cache-Control", "private, no-store")
  @Get("me")
  me(@CurrentUser() user?: AuthUser) {
    return this.life.hub(requireUser(user));
  }

  @Roles("PLATFORM_ADMIN")
  @Header("Cache-Control", "private, no-store")
  @Get("config")
  config(@CurrentUser() user?: AuthUser) {
    return this.life.config(requireUser(user));
  }

  @Roles("PLATFORM_ADMIN")
  @Put("config")
  saveConfig(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.saveConfig(requireUser(user), body);
  }

  @Roles(...DESK)
  @Header("Cache-Control", "private, no-store")
  @Get("desk")
  desk(@CurrentUser() user?: AuthUser) {
    return this.life.desk(requireUser(user));
  }

  @Roles("PLATFORM_ADMIN", "PASTOR", "SECRETARIA", "EDITOR_SITE", "PUBLICADOR_SITE")
  @Post("posts")
  createPost(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.savePost(requireUser(user), body);
  }

  @Roles("PLATFORM_ADMIN", "PASTOR", "SECRETARIA", "EDITOR_SITE", "PUBLICADOR_SITE")
  @Patch("posts/:id")
  updatePost(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.savePost(requireUser(user), body, id);
  }

  @Roles(...LIFE)
  @Post("contributions")
  contribute(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.informContribution(requireUser(user), body);
  }

  @Roles("PLATFORM_ADMIN", "PASTOR", "TESOURARIA")
  @Post("contributions/:id/confirm")
  confirm(@Param("id") id: string, @CurrentUser() user?: AuthUser) {
    return this.life.confirmContribution(requireUser(user), id);
  }

  @Roles(...LIFE)
  @Post("pulse")
  pulse(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.savePulse(requireUser(user), body);
  }

  @Roles("PLATFORM_ADMIN", "PASTOR", "SECRETARIA")
  @Post("kids/rooms")
  room(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.saveRoom(requireUser(user), body);
  }

  @Roles(...LIFE)
  @Post("kids/check-in")
  checkIn(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.checkIn(requireUser(user), body);
  }

  @Roles(...LIFE)
  @Post("kids/check-in/:id/check-out")
  checkOut(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.checkOut(requireUser(user), id, body);
  }

  @Roles(...LIFE)
  @Post("support")
  support(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.openSupport(requireUser(user), body);
  }

  @Roles("PLATFORM_ADMIN", "PASTOR", "SECRETARIA")
  @Post("support/:id/reply")
  reply(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.life.replySupport(requireUser(user), id, body);
  }
}
