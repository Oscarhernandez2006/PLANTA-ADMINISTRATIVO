import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { BASES, type BaseCompra } from './calculo';

const dinero = { message: 'Escribe un valor numérico.' };

export class CrearLiquidacionDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una orden de beneficio.' })
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  ordenIds!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string;
}

export class AgregarOrdenesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una orden de beneficio.' })
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  ordenIds!: string[];
}

export class TarifasDto {
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e9) sacrificioAnimal?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e9) retomaAnimal?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e9) pielKg?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1000) grasaKgAnimal?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e9) grasaPrecioKg?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e9) viscerasAnimal?: number;
}

export class EditarLoteDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsIn(BASES as unknown as string[], { message: 'Base de compra no válida.' })
  base?: BaseCompra;

  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e7) pesoFincaKg?: number | null;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e7) precioKg?: number | null;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e11) flete?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e11) comision?: number;
  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(1e11) otros?: number;
}

export class EditarLiquidacionDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => TarifasDto)
  tarifas?: TarifasDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EditarLoteDto)
  lotes?: EditarLoteDto[];

  @IsOptional()
  @IsBoolean()
  aceptaFrioEstimado?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string | null;

  // Datos para SIESA de la hoja CANAL (se pueden completar también ya liquidada).
  @IsOptional() @IsString() @MaxLength(40) facturaProveedor?: string | null;
  @IsOptional() @IsString() @MaxLength(20) nitProveedor?: string | null;
  @IsOptional() @IsString() @MaxLength(20) nitFlete?: string | null;
  @IsOptional() @IsString() @MaxLength(20) nitComisionista?: string | null;
}

export class MotivoDto {
  @IsString()
  @MinLength(5, { message: 'Escribe el motivo (mínimo 5 caracteres).' })
  @MaxLength(300)
  motivo!: string;
}

export class SiesaDto {
  /** Número del documento en SIESA cuando la carga se hizo a mano (mientras no haya conexión). */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  documento?: string;
}

export class ConfigDto extends TarifasDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  clientesPropios?: string[];

  @IsOptional()
  @IsIn(BASES as unknown as string[], { message: 'Base de compra no válida.' })
  baseDefecto?: BaseCompra;

  @IsOptional() @Type(() => Number) @IsNumber({}, dinero) @Min(0) @Max(20) mermaFrioPct?: number;
}

/** Tarifas y base propias de un proveedor; null (o vacío) = usar el estándar. */
export class ConfigProveedorDto extends TarifasDto {
  @IsString()
  @MinLength(2, { message: 'Indica el proveedor.' })
  @MaxLength(200)
  proveedor!: string;

  @IsOptional()
  @IsIn(BASES as unknown as string[], { message: 'Base de compra no válida.' })
  baseDefecto?: BaseCompra | null;
}
