import { Global, Module } from '@nestjs/common';
import { FirebaseController } from './firebase.controller';
import { FirebaseMessagingService } from './firebase-messaging.service';

@Global()
@Module({
  controllers: [FirebaseController],
  providers: [FirebaseMessagingService],
  exports: [FirebaseMessagingService],
})
export class FirebaseModule {}
