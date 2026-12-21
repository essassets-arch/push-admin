import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { TargetingModule } from '../targeting/targeting.module';
import { SchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';

@Module({
  imports: [TargetingModule, DeliveryModule],
  controllers: [SchedulesController],
  providers: [SchedulesService],
  exports: [SchedulesService],
})
export class SchedulesModule {}
