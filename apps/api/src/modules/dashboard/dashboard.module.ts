import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { EmbalajeModule } from '../embalaje/embalaje.module';
import { DespachoModule } from '../despacho/despacho.module';
import { InventarioModule } from '../inventario/inventario.module';

@Module({
  imports: [EmbalajeModule, DespachoModule, InventarioModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
