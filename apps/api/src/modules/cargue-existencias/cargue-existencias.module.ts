import { Module } from '@nestjs/common';
import { CargueExistenciasController } from './cargue-existencias.controller';
import { CargueExistenciasService } from './cargue-existencias.service';

/** 02. Recibo de materia prima → Cargue de existencias canales (inventario desde Excel). */
@Module({
  controllers: [CargueExistenciasController],
  providers: [CargueExistenciasService],
})
export class CargueExistenciasModule {}
