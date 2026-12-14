import { Module } from '@nestjs/common';
import { BodegasController } from './bodegas.controller';
import { BodegasService } from './bodegas.service';
import { GeneralBodegasController } from './general-bodegas.controller';
import { GeneralBodegasService } from './general-bodegas.service';
import { GeneralCanalesController } from './general-canales.controller';
import { GeneralCanalesService } from './general-canales.service';
import { GeneralProductosController } from './general-productos.controller';
import { GeneralProductosService } from './general-productos.service';

/** 08B Inventario: general productos (por cliente y por bodega), general canales, bodegas. */
@Module({
  controllers: [GeneralProductosController, GeneralBodegasController, GeneralCanalesController, BodegasController],
  providers: [GeneralProductosService, GeneralBodegasService, GeneralCanalesService, BodegasService],
  exports: [GeneralProductosService, GeneralCanalesService],
})
export class InventarioModule {}
