import { Module } from '@nestjs/common';
import { LogisticaController, PunteoLoteController } from './logistica.controller';
import { LogisticaService } from './logistica.service';

/** Órdenes de inventario (punteo): 07B Logística (por bodega) y 08B Inventario → Punteo por lote (por OP). */
@Module({
  controllers: [LogisticaController, PunteoLoteController],
  providers: [LogisticaService],
})
export class LogisticaModule {}