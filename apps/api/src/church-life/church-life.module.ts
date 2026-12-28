import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PilotModule } from "../pilot/pilot.module";
import { ChurchLifeController } from "./church-life.controller";
import { ChurchLifeService } from "./church-life.service";

@Module({
  imports: [AuthModule, PilotModule],
  controllers: [ChurchLifeController],
  providers: [ChurchLifeService],
})
export class ChurchLifeModule {}
