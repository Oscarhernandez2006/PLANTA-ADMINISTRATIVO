import { IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator';

/**
 * Registrar una orden de inventario (punteo). Por bodega (07B Logística) o por lote/orden de
 * producción (08B Inventario → Punteo por lote): se manda una de las dos. La fecha de proceso
 * siempre es la de hoy (calendario) y no se cambia después.
 */
export class CrearOrdenInventarioDto {
  @ValidateIf((o) => !o.productionOrderId)
  @IsUUID('4', { message: 'Selecciona la bodega.' })
  bodegaId?: string;

  @ValidateIf((o) => !o.bodegaId)
  @IsUUID('4', { message: 'Selecciona la orden de producción.' })
  productionOrderId?: string;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';
}

/** Editar información: bodega u orden de producción solo sin punteos; estado siempre; la fecha no. */
export class EditarOrdenInventarioDto {
  @IsOptional()
  @IsUUID('4', { message: 'Selecciona la bodega.' })
  bodegaId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Selecciona la orden de producción.' })
  productionOrderId?: string;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';
}