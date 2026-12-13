import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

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

  /* 2.0 */
  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsString()
  @Length(0, 12)
  placa?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsString()
  @Length(0, 120)
  conductor?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsInt()
  @Min(0)
  @Max(5000)
  cantidad?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsString()
  @Length(0, 40)
  referenciaLote?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha de expedición debe ser AAAA-MM-DD.' })
  guiaExpedicion?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha de vencimiento debe ser AAAA-MM-DD.' })
  guiaVence?: string | null;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  motivo?: string;
}

/** Adjunto de la guía (PDF/imagen en base64): la guía escaneada desde el celular o el computador. */
export class AdjuntoGuiaDto {
  // `nombre` y `base64` llevan @Matches para que el MayusculasPipe no los toque (el base64 se dañaría).
  @IsString()
  @Length(1, 120)
  @Matches(/^[^\\/:*?"<>|\u0000-\u001f]+$/)
  nombre!: string;

  @IsIn(['application/pdf', 'image/jpeg', 'image/png'])
  mime!: string;

  @IsString()
  @Length(10, 25_000_000)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  base64!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  paginas?: number;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  descripcion?: string;
}

const PIEZAS = ['canal', 'cizq', 'cder'] as const;
const CANAL_TIPOS = ['canal_completa', 'media_canal', 'media_canal_con_cola', 'media_canal_sin_cola'] as const;

export class PiezaCanalEdicionDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(9999)
  pesoKg?: number;

  /** Peso en frío (kg de despacho); solo si la pieza ya salió en una OD/DC (exige la acción `editar`). */
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(9999)
  pecfKg?: number;

  /** CIZQ ↔ CDER (si la otra mitad ya está pesada, se intercambian). */
  @IsOptional()
  @IsIn(PIEZAS)
  pieza?: (typeof PIEZAS)[number];

  @IsOptional()
  @IsString()
  @Length(0, 120)
  destino?: string;

  /** Bodega destino del catálogo; '' = quitar bodega. */
  @IsOptional()
  @IsString()
  @Length(0, 40)
  bodegaId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  cava?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  observaciones?: string;
}

/** Pieza que faltó pesar en planta (p. ej. la CDER de una media canal) y se digita aquí. */
export class PiezaNuevaDto {
  @IsIn(PIEZAS)
  pieza!: (typeof PIEZAS)[number];

  @IsNumber()
  @Min(0.01)
  @Max(9999)
  pesoKg!: number;
}

export class AnimalCanalEdicionDto {
  @IsUUID('4')
  eventoId!: string;

  /** Peso en pie (kg) del animal en Peso en Pie. */
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(9999)
  pepKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(999)
  pielKg?: number;

  @IsOptional()
  @IsIn(['vaca', 'novilla', 'toro', 'novillo', 'bufalo', 'bufala'])
  canalAnimalTipo?: 'vaca' | 'novilla' | 'toro' | 'novillo' | 'bufalo' | 'bufala';

  @IsOptional()
  @IsIn(CANAL_TIPOS)
  canalTipo?: (typeof CANAL_TIPOS)[number];

  @IsOptional()
  @IsBoolean()
  conCola?: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  expendio?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PiezaCanalEdicionDto)
  piezas?: PiezaCanalEdicionDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PiezaNuevaDto)
  piezasNuevas?: PiezaNuevaDto[];
}

/** Editar información canal caliente: cambios por animal (solo se envía lo que cambió). */
export class EditarCanalCalienteDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => AnimalCanalEdicionDto)
  animales!: AnimalCanalEdicionDto[];

  /** Motivo general del guardado (queda en la bitácora y en cada rastro). */
  @IsOptional()
  @IsString()
  @Length(0, 300)
  motivo?: string;

  /** El usuario ya confirmó los cambios grandes (> 10 %) y los de una OB cerrada. */
  @IsOptional()
  @IsBoolean()
  confirmado?: boolean;
}
