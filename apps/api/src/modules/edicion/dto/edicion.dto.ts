import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Min, ValidateNested } from 'class-validator';

/** Editar guía: la guía no cambia; sí el cliente, la procedencia, el proveedor, el estado y la nota. */
export class EditarGuiaDto {
  @IsOptional()
  @IsString()
  @Length(1, 200)
  cliente?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  procedencia?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  proveedor?: string;

  /** activo = guía abierta en Peso en Pie; inactivo = cerrada. */
  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  estado?: 'activo' | 'inactivo';

  @IsOptional()
  @IsString()
  @Length(0, 1000)
  observaciones?: string;
}

export class PiezaCanalEdicionDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  pesoKg?: number;

  /** Peso en frío (kg de despacho); solo si la pieza ya salió en una OD/DC. */
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  pecfKg?: number;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  destino?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  bodega?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  cava?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  observaciones?: string;
}

export class AnimalCanalEdicionDto {
  @IsUUID('4')
  eventoId!: string;

  /** Peso en pie (kg) del animal en Peso en Pie. */
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  pepKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  pielKg?: number;

  @IsOptional()
  @IsIn(['vaca', 'novilla', 'toro', 'novillo', 'bufalo', 'bufala'])
  canalAnimalTipo?: 'vaca' | 'novilla' | 'toro' | 'novillo' | 'bufalo' | 'bufala';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PiezaCanalEdicionDto)
  piezas?: PiezaCanalEdicionDto[];
}

/** Editar información canal caliente: cambios por animal (solo se envía lo que cambió). */
export class EditarCanalCalienteDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => AnimalCanalEdicionDto)
  animales!: AnimalCanalEdicionDto[];
}
