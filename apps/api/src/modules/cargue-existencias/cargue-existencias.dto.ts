import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Una canal del reporte (fila de la tabla de piezas). */
export class CargueFilaDto {
  @IsInt()
  @Min(1)
  n!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  lote?: string;

  /** Fecha de sacrificio (YYYY-MM-DD). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fecha?: string;

  /** Código del animal en el sacrificio. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  codigo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  turno?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  genero?: string;

  @IsString()
  @MaxLength(60)
  barcode!: string;

  @IsString()
  @MaxLength(120)
  tipo!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(2000)
  calienteKg!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(2000)
  frioKg!: number;
}

export class ArchivoDto {
  @IsString()
  @MaxLength(200)
  nombre!: string;

  /** Contenido en base64 (sin el prefijo data:). El @Matches lo excluye del pase a MAYÚSCULAS. */
  @IsString()
  @Matches(/^[A-Za-z0-9+/=\s]+$/, { message: 'El archivo no está en base64.' })
  base64!: string;
}

export class CrearCargueDto {
  @IsUUID()
  clienteId!: string;

  @IsUUID()
  bodegaId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(999)
  cava!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  numeroReporte?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fechaReporte?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => CargueFilaDto)
  filas!: CargueFilaDto[];

  @ValidateNested()
  @Type(() => ArchivoDto)
  excel!: ArchivoDto;

  @ValidateNested()
  @Type(() => ArchivoDto)
  pdf!: ArchivoDto;
}

export class ValidarCargueDto {
  @IsArray()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  barcodes!: string[];
}
