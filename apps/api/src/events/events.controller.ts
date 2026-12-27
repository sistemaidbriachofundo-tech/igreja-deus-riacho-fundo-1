import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { ROLE_CODES } from "@idbrf/shared";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  MaxLength,
} from "class-validator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Public } from "../auth/decorators/public.decorator";
import { AllowSystemFunction, Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user";
import { ReceivingAccountService } from "../finance/receiving-account.service";
import { ReportsService } from "../reports/reports.service";
import { EventChurchPaymentService } from "./event-church-payment.service";
import { EventRegistrationsService } from "./event-registrations.service";
import { EventsService } from "./events.service";
import {
  CreateRegistrationBody,
  CreateResourceOptionBody,
  GuardianAuthorizationBody,
} from "./registration.dto";

class CreateEventBody {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  slug!: string;

  @IsString()
  @MinLength(1)
  startsAt!: string;

  @IsOptional()
  @IsString()
  endsAt?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  imageUrl?: string | null;

  @IsOptional()
  @IsString()
  locationText?: string | null;

  @IsOptional()
  @IsString()
  ministryId?: string | null;

  @IsOptional()
  @IsBoolean()
  featuredOnHome?: boolean;

  @IsOptional()
  @IsIn(["REGISTRATION", "PARTICIPANT"])
  ticketPolicy?: "REGISTRATION" | "PARTICIPANT";
}

class PatchEventBody {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  slug?: string;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  imageUrl?: string | null;

  @IsOptional()
  @IsString()
  locationText?: string | null;

  @IsOptional()
  @IsString()
  ministryId?: string | null;

  @IsOptional()
  @IsBoolean()
  featuredOnHome?: boolean;

  @IsOptional()
  @IsIn(["REGISTRATION", "PARTICIPANT"])
  ticketPolicy?: "REGISTRATION" | "PARTICIPANT";

  @IsOptional()
  @IsIn(["DRAFT", "PUBLISHED", "CANCELLED", "ARCHIVED"])
  status?: "DRAFT" | "PUBLISHED" | "CANCELLED" | "ARCHIVED";
}

class CreateModalityBody {
  @IsString()
  @MinLength(1)
  code!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsIn(["INDIVIDUAL", "COUPLE", "FAMILY", "CUSTOM"])
  kind?: "INDIVIDUAL" | "COUPLE" | "FAMILY" | "CUSTOM";

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  minPartySize?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  maxPartySize?: number;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

class CreateLotBody {
  @IsString()
  @MinLength(1)
  code!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  modalityId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceCents?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  opensAt?: string | null;

  @IsOptional()
  @IsString()
  closesAt?: string | null;

  @IsOptional()
  @IsIn(["DRAFT", "OPEN", "CLOSED"])
  status?: "DRAFT" | "OPEN" | "CLOSED";

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsString()
  receivingAccountId?: string | null;

  @IsOptional()
  @IsIn(["PIX", "MERCADO_PAGO"])
  paymentProvider?: "PIX" | "MERCADO_PAGO";
}

class EventCheckInBody {
  @IsString()
  @MinLength(8)
  checkInCode!: string;
}

class ReconcileChurchPaymentBody {
  @IsBoolean()
  bankCreditConfirmed!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  bankCreditReference?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  bankCreditAmountCents?: number;
}

class CheckInBody {
  @IsOptional()
  @IsString()
  checkInCode?: string;
}

class MockPaymentWebhookBody {
  @IsString()
  @MinLength(1)
  paymentIntentId!: string;

  @IsIn(["CONFIRMED_MOCK", "FAILED_MOCK"])
  status!: "CONFIRMED_MOCK" | "FAILED_MOCK";

  @IsOptional()
  @IsString()
  providerRef?: string | null;
}

const EVENT_STAFF = [
  ROLE_CODES.SECRETARIA,
  ROLE_CODES.PASTOR,
  ROLE_CODES.PLATFORM_ADMIN,
] as const;

/** Dar uma inscrição como paga sem lançamento contábil não cabe a líder de ministério. */
const EVENT_PAYMENT_STAFF = [
  ROLE_CODES.SECRETARIA,
  ROLE_CODES.PASTOR,
  ROLE_CODES.PLATFORM_ADMIN,
] as const;

@Controller("events")
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly registrations: EventRegistrationsService,
    private readonly reports: ReportsService,
    private readonly churchPayments: EventChurchPaymentService,
    private readonly receivingAccounts: ReceivingAccountService,
  ) {}

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateEventBody) {
    return this.events.create(user, body);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.events.list(user);
  }

  @Roles(ROLE_CODES.TESOURARIA)
  @Get("conciliacao")
  treasuryEvents(@CurrentUser() user: AuthUser) {
    return this.churchPayments.eventsForTreasury(user);
  }

  @Roles(...EVENT_STAFF, ROLE_CODES.TESOURARIA)
  @AllowSystemFunction("events")
  @Get("receiving-accounts")
  receivingAccountsList(@CurrentUser() user: AuthUser) {
    return this.receivingAccounts.listForEvents(user);
  }

  @Roles(ROLE_CODES.TESOURARIA)
  @Get(":eventId/pix-pendentes")
  pendingPix(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.churchPayments.pending(user, eventId);
  }

  @Roles(ROLE_CODES.TESOURARIA)
  @Post("payments/:paymentIntentId/reconcile")
  reconcile(
    @CurrentUser() user: AuthUser,
    @Param("paymentIntentId") paymentIntentId: string,
    @Body() body: ReconcileChurchPaymentBody,
  ) {
    return this.churchPayments.reconcile(user, paymentIntentId, body.bankCreditConfirmed, body.bankCreditReference, body.bankCreditAmountCents);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/attendance")
  attendance(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.reports.participation(user, { eventId });
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/check-in")
  checkInOnEvent(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: EventCheckInBody,
  ) {
    return this.registrations.checkInOnEvent(user, eventId, body.checkInCode);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId")
  get(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.events.get(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Patch(":eventId")
  patch(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: PatchEventBody,
  ) {
    return this.events.patch(user, eventId, body);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/publish")
  publish(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.events.publish(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.events.cancel(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/archive")
  archive(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.events.archive(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/modalities")
  createModality(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: CreateModalityBody,
  ) {
    return this.registrations.createModality(user, eventId, body);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/modalities")
  listModalities(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
  ) {
    return this.registrations.listModalities(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/lots")
  createLot(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: CreateLotBody,
  ) {
    return this.registrations.createLot(user, eventId, body);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/lots")
  listLots(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string) {
    return this.registrations.listLots(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/lodging-options")
  createLodgingOption(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: CreateResourceOptionBody,
  ) {
    return this.registrations.createLodgingOption(user, eventId, {
      ...body,
      kind: body.kind as
        | "NONE"
        | "SHARED"
        | "COUPLE"
        | "FAMILY"
        | "CUSTOM"
        | undefined,
    });
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/lodging-options")
  listLodgingOptions(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
  ) {
    return this.registrations.listLodgingOptions(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/meal-options")
  createMealOption(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: CreateResourceOptionBody,
  ) {
    return this.registrations.createMealOption(user, eventId, {
      ...body,
      kind: body.kind as
        | "NONE"
        | "BREAKFAST"
        | "LUNCH"
        | "DINNER"
        | "FULL_BOARD"
        | "CUSTOM"
        | undefined,
    });
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/meal-options")
  listMealOptions(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
  ) {
    return this.registrations.listMealOptions(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/transport-options")
  createTransportOption(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: CreateResourceOptionBody,
  ) {
    return this.registrations.createTransportOption(user, eventId, {
      ...body,
      kind: body.kind as
        | "NONE"
        | "OWN"
        | "EVENT_BUS"
        | "CARPOOL"
        | "CUSTOM"
        | undefined,
    });
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/transport-options")
  listTransportOptions(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
  ) {
    return this.registrations.listTransportOptions(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Get(":eventId/registrations")
  listRegistrations(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
  ) {
    return this.registrations.listRegistrations(user, eventId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":eventId/registrations")
  createRegistration(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
    @Body() body: CreateRegistrationBody,
  ) {
    return this.registrations.createStaffRegistration(user, eventId, body);
  }
}

@Controller("registrations")
export class RegistrationsController {
  constructor(private readonly registrations: EventRegistrationsService) {}

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":registrationId/check-in")
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param("registrationId") registrationId: string,
    @Body() body: CheckInBody,
  ) {
    return this.registrations.checkIn(user, registrationId, body.checkInCode);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":registrationId/cancel")
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("registrationId") registrationId: string,
  ) {
    return this.registrations.cancel(user, registrationId);
  }

  @Roles(...EVENT_STAFF)
  @AllowSystemFunction("events")
  @Post(":registrationId/guardian-authorization")
  setGuardianAuthorization(
    @CurrentUser() user: AuthUser,
    @Param("registrationId") registrationId: string,
    @Body() body: GuardianAuthorizationBody,
  ) {
    return this.registrations.setGuardianAuthorization(
      user,
      registrationId,
      body,
    );
  }

  /** Confirma pagamento externo (Pix/transferência) sem gateway — staff only. */
  @Roles(...EVENT_PAYMENT_STAFF)
  @Post(":registrationId/confirm-manual-payment")
  confirmManualPayment(
    @CurrentUser() user: AuthUser,
    @Param("registrationId") registrationId: string,
  ) {
    return this.registrations.confirmManualPayment(user, registrationId);
  }
}

@Controller("webhooks/event-payments")
export class EventPaymentWebhookController {
  constructor(private readonly registrations: EventRegistrationsService) {}

  /** Stub assinado + idempotente — status apenas PENDING→CONFIRMED_MOCK|FAILED_MOCK. */
  @Public()
  @Post("mock")
  mockConfirm(
    @Headers("x-webhook-signature") signature: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: MockPaymentWebhookBody,
  ) {
    return this.registrations.handleMockPaymentWebhook({
      signatureHeader: signature,
      idempotencyKey,
      paymentIntentId: body.paymentIntentId,
      status: body.status,
      providerRef: body.providerRef,
    });
  }
}
