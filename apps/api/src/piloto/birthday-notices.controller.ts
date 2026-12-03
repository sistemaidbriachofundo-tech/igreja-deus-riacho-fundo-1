import { Body, Controller, Get, Header, Post, Query } from "@nestjs/common";
import { ROLE_CODES } from "@idbrf/shared";
import { IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user";
import { BirthdayNoticesService } from "./birthday-notices.service";

class BirthdayAppNoticeBody {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  personId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(1200)
  message!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  recipientName!: string;
}

@Controller("reports")
@Roles(ROLE_CODES.SECRETARIA, ROLE_CODES.PASTOR, ROLE_CODES.PLATFORM_ADMIN)
export class BirthdayNoticesController {
  constructor(private readonly notices: BirthdayNoticesService) {}

  @Get("birthday-audiences")
  @Header("Cache-Control", "private, no-store")
  audience(
    @CurrentUser() actor: AuthUser,
    @Query("ministryId") ministryId?: string,
    @Query("groupId") groupId?: string,
    @Query("mentorPersonId") mentorPersonId?: string,
    @Query("trackId") trackId?: string,
    @Query("exclusiveTrack") exclusiveTrack?: string,
  ) {
    return this.notices.audience(actor, {
      ministryId, groupId, mentorPersonId, trackId, exclusiveTrack: exclusiveTrack === "1",
    });
  }

  @Post("birthday-notices/run")
  run(@CurrentUser() actor: AuthUser) {
    return this.notices.run(actor);
  }

  @Post("birthday-app-notice")
  @Header("Cache-Control", "private, no-store")
  dispatch(@CurrentUser() actor: AuthUser, @Body() body: BirthdayAppNoticeBody) {
    return this.notices.dispatchAppNotice(actor, body);
  }

  @Get("birthday-app-notice/receipts")
  @Header("Cache-Control", "private, no-store")
  receipt(@CurrentUser() actor: AuthUser, @Query("personId") personId = "") {
    return this.notices.latestAppReceipt(actor, personId);
  }

  @Get("birthday-care")
  @Roles(
    ROLE_CODES.MEMBRO,
    ROLE_CODES.CONVIDADO,
    ROLE_CODES.LIDER_MINISTERIO,
    ROLE_CODES.PASTOR,
    ROLE_CODES.SECRETARIA,
    ROLE_CODES.PLATFORM_ADMIN,
  )
  @Header("Cache-Control", "private, no-store")
  care(@CurrentUser() actor: AuthUser) {
    return this.notices.careToday(actor);
  }
}
