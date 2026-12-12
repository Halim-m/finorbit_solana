import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import {
  CampaignInput,
  EligibilityInput,
  FromCoinGeckoBody,
  type AdminCampaign,
  type CampaignInput as CampaignDraft,
} from '@finscope/contracts';
import { RateLimit } from '../../../shared/http/rate-limit.guard.js';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard, JuryCanRead } from '../../identity/index.js';
import { CampaignAdmin } from '../application/campaign-admin.js';

@Controller('admin/campaigns')
@UseGuards(AdminGuard)
export class CampaignAdminController {
  constructor(private readonly admin: CampaignAdmin) {}

  @Get()
  @JuryCanRead()
  list() {
    return this.admin.list();
  }

  @Get(':id')
  @JuryCanRead()
  get(@Param('id', ParseIntPipe) id: number): Promise<AdminCampaign> {
    return this.admin.get(id);
  }

  @Post('from-coingecko')
  @HttpCode(200)
  fromCoinGecko(@Body(new ZodPipe(FromCoinGeckoBody)) body: FromCoinGeckoBody): Promise<AdminCampaign> {
    return this.admin.fromCoinGecko(body);
  }

  /** The draft from-coingecko would save, without saving it: the jury's console shows what a campaign would be. */
  @Post('from-coingecko/preview')
  @HttpCode(200)
  @JuryCanRead()
  @RateLimit({ bucket: 'cg-preview', limit: 20, windowSeconds: 60, by: 'user', scope: 'local' })
  preview(@Body(new ZodPipe(FromCoinGeckoBody)) body: FromCoinGeckoBody): Promise<CampaignDraft> {
    return this.admin.previewFromCoinGecko(body);
  }

  // id 0 creates a draft; any other id replaces that draft
  @Put(':id')
  save(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(CampaignInput)) body: CampaignInput): Promise<AdminCampaign> {
    return this.admin.save(id, body);
  }

  @Put(':id/eligibility')
  eligibility(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(EligibilityInput)) body: EligibilityInput): Promise<AdminCampaign> {
    return this.admin.setEligibility(id, body);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(@Param('id', ParseIntPipe) id: number): Promise<AdminCampaign> {
    return this.admin.publish(id);
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@Param('id', ParseIntPipe) id: number): Promise<AdminCampaign> {
    return this.admin.close(id);
  }
}
