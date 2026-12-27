import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MinistriesModule } from "../ministries/ministries.module";
import { PilotModule } from "../pilot/pilot.module";
import { PersonalRostersModule } from "../rosters/personal-rosters.module";
import { ChurchOrganizationController } from "./church-organization.controller";
import { ChurchOrganizationService } from "./church-organization.service";

@Module({
  imports: [AuthModule, PilotModule, MinistriesModule, PersonalRostersModule],
  controllers: [ChurchOrganizationController],
  providers: [ChurchOrganizationService],
})
export class ChurchOrganizationModule {}
