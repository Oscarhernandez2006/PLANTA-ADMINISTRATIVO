import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { EmbalajeModule } from '../embalaje/embalaje.module';
import { DespachoModule } from '../despacho/despacho.module';

@Module({
  imports: [EmbalajeModule, DespachoModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
