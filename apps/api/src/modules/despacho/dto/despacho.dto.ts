import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength, ValidateIf } from 'class-validator';

/* 08A Despacho → Registrar / Editar información de una orden de despacho (DC) y Guías de transporte. */

export const TIPOS_DC = ['caliente', 'frio', 'posta'] as const;
export type TipoDC = (typeof TIPOS_DC)[number];

/** Registrar O.D. 2.0: tipo de despacho, cliente (y tienda si es posta a una tienda, o punto de
 * envío en canales), estado, fecha de proceso hoy o mañana (permiso `programar`) y confirmación
 * cuando ya hay una orden igual abierta. La fecha de registro siempre es la de hoy. */
export class CrearOrdenDespachoDto {
  @IsIn(TIPOS_DC, { message: 'Selecciona el tipo de despacho.' })
  tipo!: TipoDC;

  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'La tienda no es válida.' })
  tiendaId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'El punto de envío no es válido.' })
  puntoEnvioId?: string | null;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';

  /** 'hoy' (por defecto) o 'manana'. */
  @IsOptional()
  @IsIn(['hoy', 'manana'])
  processDate?: 'hoy' | 'manana';

  /** Ya vio que hay una orden igual abierta y quiere crear otra. */
  @IsOptional()
  @IsBoolean()
  confirmado?: boolean;
}

/** Registrar en lote (permiso `lote`): una DC de posta por tienda, misma numeración consecutiva. */
export class CrearLoteOrdenesDespachoDto {
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Marca al menos una tienda.' })
  @ArrayMaxSize(60)
  @IsUUID('4', { each: true })
  tiendaIds!: string[];

  @IsOptional()
  @IsIn(['hoy', 'manana'])
  processDate?: 'hoy' | 'manana';

  @IsOptional()
  @IsBoolean()
  confirmado?: boolean;
}

/** Editar información: tipo, cliente y tienda solo mientras no haya nada registrado; estado
 * activo/inactivo mientras la orden no esté alistada (cerrada). */
export class EditarOrdenDespachoDto {
  @IsOptional()
  @IsIn(TIPOS_DC)
  tipo?: TipoDC;

  @IsOptional()
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'La tienda no es válida.' })
  tiendaId?: string | null;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';

  /** Fecha de proceso (AAAA-MM-DD): ayer, hoy o mañana (permiso `programar`); solo mientras no esté alistada. */
  @IsOptional()
  @IsString()
  @Length(10, 10)
  processDate?: string;

  /** Punto de envío (solo canales), null = al cliente. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'El punto de envío no es válido.' })
  puntoEnvioId?: string | null;

  /** Obligatorio al reabrir; opcional en los demás cambios. Queda en la bitácora. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

/** Anular (permiso `anular`): PIN de supervisor y motivo. Solo órdenes sin registros. */
export class AnularOrdenDespachoDto {
  @IsString()
  @Length(4, 12)
  pin!: string;

  @IsString()
  @Length(3, 300, { message: 'Escribe el motivo (mínimo 3 letras).' })
  motivo!: string;
}

/** Cerrar / alistar desde el administrativo (permiso `cerrar`): PIN, motivo, destino y confirmación de piezas sin peso en frío. */
export class CerrarOrdenDespachoDto {
  @IsString()
  @Length(4, 12)
  pin!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'El punto de envío no es válido.' })
  puntoEnvioId?: string | null;

  @IsOptional()
  @IsBoolean()
  confirmarSinPesoFrio?: boolean;
}

/** Acciones en lote desde la lista de Editar: cerrar o anular varias con un PIN y un motivo. */
export class LoteOrdenesDespachoDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  ids!: string[];

  @IsString()
  @Length(4, 12)
  pin!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

/** Agregar guía de transporte: el vehículo y la orden de despacho (remisión) que lleva. Con
 * remisiones por tienda, `pickingIds` son las tiendas que van en este camión (vacío = todas las
 * que aún no tienen guía). */
export class CrearGuiaTransporteDto {
  @IsUUID('4', { message: 'Selecciona la orden de despacho.' })
  canalDispatchOrderId!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  pickingIds?: string[];

  @IsString()
  @MinLength(2, { message: 'Escribe el tipo de vehículo.' })
  @MaxLength(60)
  tipoVehiculo!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe la placa.' })
  @MaxLength(20)
  placa!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el nombre del conductor.' })
  @MaxLength(120)
  conductor!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  cedula?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacion?: string;
}

export class EliminarGuiaTransporteDto {
  @IsString()
  @Length(4, 12, { message: 'Ingresa el PIN del supervisor.' })
  pin!: string;
}
