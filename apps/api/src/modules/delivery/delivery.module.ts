import { Module } from '@nestjs/common';
import { TargetingModule } from '../targeting/targeting.module';
import { DeliveryService } from './delivery.service';

@Module({
  imports: [TargetingModule],
  providers: [DeliveryService],
  exports: [DeliveryService],
})
export class DeliveryModule {}
