import { Controller, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { VisitsService } from './visits.service';

@Controller('visits')
export class VisitsController {
  constructor(private visits: VisitsService) {}
  @Public() @Post()
  record(@Req() request: Request) { return this.visits.record(request); }
}
