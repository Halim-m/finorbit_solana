import { Body, Controller, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { DisqualifyBody } from '@finscope/contracts';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard } from '../../identity/index.js';
import { DisqualifyWinner } from '../application/disqualify-winner.js';

@Controller('admin/campaigns')
@UseGuards(AdminGuard)
export class QuizAdminController {
  constructor(private readonly disqualify: DisqualifyWinner) {}

  // the response is the refreshed winners list, which the rewards module serves; here only the action
  @Post(':id/disqualify')
  @HttpCode(200)
  async run(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(DisqualifyBody)) body: { userId: number; reason: string },
  ): Promise<{ promoted: number | null }> {
    return this.disqualify.execute(id, body.userId, body.reason);
  }
}
