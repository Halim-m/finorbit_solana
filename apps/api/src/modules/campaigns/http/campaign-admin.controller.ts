import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import {
  CampaignInput,
  EligibilityInput,
  FromCoinGeckoBody,
  type AdminCampaign,
} from '@finscope/contracts';
import { ZodPipe } from '../../../shared/http/zod.pipe.js';
import { AdminGuard } from '../../identity/index.js';
import { CampaignAdmin } from '../application/campaign-admin.js';

@Controller('admin/campaigns')
@UseGuards(AdminGuard)
export class CampaignAdminController {
  constructor(private readonly admin: CampaignAdmin) {}

  @Get()
  list() {
    return this.admin.list();
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number): Promise<AdminCampaign> {
    return this.admin.get(id);
  }

  @Post('from-coingecko')
  @HttpCode(200)
  fromCoinGecko(@Body(new ZodPipe(FromCoinGeckoBody)) body: FromCoinGeckoBody): Promise<AdminCampaign> {
    return this.admin.fromCoinGecko(body);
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
