import { Module } from '@nestjs/common';
import { EmbalajeController } from './embalaje.controller';
import { EtiquetasService } from './etiquetas.service';

/** 07 Embalaje: consulta de etiquetas con su trazabilidad completa. */
@Module({
  controllers: [EmbalajeController],
  providers: [EtiquetasService],
  exports: [EtiquetasService],
})
export class EmbalajeModule {}
