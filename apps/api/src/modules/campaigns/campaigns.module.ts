import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { TargetingModule } from '../targeting/targeting.module';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';

@Module({
  imports: [TargetingModule, DeliveryModule],
  controllers: [CampaignsController],
  providers: [CampaignsService],
  exports: [CampaignsService],
})
export class CampaignsModule {}
