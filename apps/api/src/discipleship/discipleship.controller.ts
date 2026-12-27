import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ROLE_CODES } from "@idbrf/shared";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { Type } from "class-transformer";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { AllowSystemFunction, Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user";
import { DiscipleshipService } from "./discipleship.service";

class CreateTrackBody {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

class CreateStageBody {
  @IsString()
  @MinLength(1)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sortOrder?: number;
}

class EditStageBody {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  title!: string;

  @IsString()
  @MaxLength(280)
  description!: string;
}

class CreateEnrollmentBody {
  @IsString()
  @MinLength(1)
  trackId!: string;

  @IsString()
  @MinLength(1)
  personId!: string;

  @IsOptional()
  @IsString()
  mentorPersonId?: string;
}

class UpdateEnrollmentStatusBody {
  @IsString()
  @IsIn(["ACTIVE", "COMPLETED", "PAUSED", "CANCELLED"])
  status!: string;
}

class UpdateMentorBody {
  @IsOptional()
  @IsString()
  @MinLength(1)
  mentorPersonId!: string | null;
}

class RegisterMentorBody {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  personId!: string;
}

class RecordProgressBody {
  @IsString()
  @MinLength(1)
  stageId!: string;

  @IsString()
  @IsIn(["STARTED", "COMPLETED", "REOPENED"])
  kind!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

/**
 * Permissões da trilha, por operação. Grupos de amizade não entram aqui.
 * - Leitura (GET trilhas, pessoas, etapas, mentores, matrículas e progresso):
 *   pastor, liderança, administração e secretaria da própria congregação.
 * - Matrícula (POST /enrollments, PATCH da situação e do mentor): os mesmos.
 * - Estrutura (POST trilha, etapa e mentor; PATCH etapa; POST progresso):
 *   pastor, liderança e administração. A secretaria não cria a trilha.
 */
const TRACK_LEAD = [
  ROLE_CODES.PASTOR,
  ROLE_CODES.LIDER_MINISTERIO,
  ROLE_CODES.PLATFORM_ADMIN,
] as const;
const TRACK_READ = [...TRACK_LEAD, ROLE_CODES.SECRETARIA] as const;

@Controller("discipleship")
export class DiscipleshipController {
  constructor(private readonly discipleship: DiscipleshipService) {}

  @Roles(...TRACK_LEAD)
  @AllowSystemFunction("connection")
  @Post("tracks")
  createTrack(@CurrentUser() user: AuthUser, @Body() body: CreateTrackBody) {
    return this.discipleship.createTrack(user, body);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Get("tracks")
  listTracks(@CurrentUser() user: AuthUser) {
    return this.discipleship.listTracks(user);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Header("Cache-Control", "private, no-store")
  @Get("people")
  searchPeople(@CurrentUser() user: AuthUser, @Query("q") q = "") {
    return this.discipleship.searchPeople(user, q);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Get("tracks/:trackId/mentors")
  listMentors(@CurrentUser() user: AuthUser, @Param("trackId") trackId: string) {
    return this.discipleship.listMentors(user, trackId);
  }

  @Roles(...TRACK_LEAD)
  @AllowSystemFunction("connection")
  @Post("tracks/:trackId/mentors")
  registerMentor(@CurrentUser() user: AuthUser, @Param("trackId") trackId: string, @Body() body: RegisterMentorBody) {
    return this.discipleship.registerMentor(user, trackId, body.personId);
  }

  @Roles(...TRACK_LEAD)
  @AllowSystemFunction("connection")
  @Post("tracks/:trackId/stages")
  createStage(
    @CurrentUser() user: AuthUser,
    @Param("trackId") trackId: string,
    @Body() body: CreateStageBody,
  ) {
    return this.discipleship.createStage(user, trackId, body);
  }

  @Roles(...TRACK_LEAD)
  @AllowSystemFunction("connection")
  @Patch("tracks/:trackId/stages/:stageId")
  editStage(@CurrentUser() user: AuthUser, @Param("trackId") trackId: string,
    @Param("stageId") stageId: string, @Body() body: EditStageBody) {
    return this.discipleship.editStage(user, trackId, stageId, body);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Get("tracks/:trackId/stages")
  listStages(
    @CurrentUser() user: AuthUser,
    @Param("trackId") trackId: string,
  ) {
    return this.discipleship.listStages(user, trackId);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Post("enrollments")
  enroll(@CurrentUser() user: AuthUser, @Body() body: CreateEnrollmentBody) {
    return this.discipleship.enroll(user, body);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Get("enrollments")
  listEnrollments(
    @CurrentUser() user: AuthUser,
    @Query("trackId") trackId?: string,
    @Query("personId") personId?: string,
    @Query("status") status?: string,
  ) {
    return this.discipleship.listEnrollments(user, {
      trackId,
      personId,
      status,
    });
  }

  @Roles(ROLE_CODES.MEMBRO, ROLE_CODES.CONVIDADO)
  @Header("Cache-Control", "private, no-store")
  @Post("me/connection")
  enrollInConnection(@CurrentUser() user: AuthUser) {
    return this.discipleship.enrollInConnection(user);
  }

  @Get("me/connection")
  myConnection(@CurrentUser() user: AuthUser) {
    return this.discipleship.myConnectionJourney(user);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Patch("enrollments/:enrollmentId")
  updateEnrollmentStatus(
    @CurrentUser() user: AuthUser,
    @Param("enrollmentId") enrollmentId: string,
    @Body() body: UpdateEnrollmentStatusBody,
  ) {
    return this.discipleship.updateEnrollmentStatus(
      user,
      enrollmentId,
      body.status,
    );
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Patch("enrollments/:enrollmentId/mentor")
  updateMentor(@CurrentUser() user: AuthUser, @Param("enrollmentId") id: string, @Body() body: UpdateMentorBody) {
    return this.discipleship.updateMentor(user, id, body.mentorPersonId);
  }

  @Roles(...TRACK_LEAD)
  @AllowSystemFunction("connection")
  @Post("enrollments/:enrollmentId/progress")
  recordProgress(
    @CurrentUser() user: AuthUser,
    @Param("enrollmentId") enrollmentId: string,
    @Body() body: RecordProgressBody,
  ) {
    return this.discipleship.recordProgress(user, enrollmentId, body);
  }

  @Roles(...TRACK_READ)
  @AllowSystemFunction("connection")
  @Get("enrollments/:enrollmentId/progress")
  getProgress(
    @CurrentUser() user: AuthUser,
    @Param("enrollmentId") enrollmentId: string,
  ) {
    return this.discipleship.getProgress(user, enrollmentId);
  }
}
