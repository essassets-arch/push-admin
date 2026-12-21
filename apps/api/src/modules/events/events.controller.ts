import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  AuthenticatedGameContext,
  CurrentGame,
  GameHmacAuth,
} from '../../common/decorators/auth.decorators';
import { GameHmacGuard } from '../../common/guards/game-hmac.guard';
import { IngestNotificationEventDto } from './events.dto';
import { EventsService } from './events.service';

@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post('ingest')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  ingest(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: IngestNotificationEventDto) {
    return this.eventsService.ingest(game, dto);
  }
}
