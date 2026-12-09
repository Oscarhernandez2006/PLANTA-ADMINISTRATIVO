import { Module } from '@nestjs/common';
import { LogisticaController } from './logistica.controller';
import { LogisticaService } from './logistica.service';

/** 07B Logística: órdenes de inventario (punteo por bodega): listar, registrar y editar. */
@Module({
  controllers: [LogisticaController],
  providers: [LogisticaService],
})
export class LogisticaModule {}
