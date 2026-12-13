import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { EmbalajeModule } from '../embalaje/embalaje.module';

@Module({
  imports: [EmbalajeModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
