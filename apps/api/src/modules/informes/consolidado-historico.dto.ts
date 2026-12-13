import { Transform } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

const limpio = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : value);
const vacioANull = ({ value }: { value: unknown }) => (value === '' ? null : value);

/** Corrección de un lote del histórico de beneficio: solo viajan los campos que cambian. */
export class EditarHistoricoDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha debe tener el formato AAAA-MM-DD.' })
  fecha?: string;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsString()
  @MaxLength(200)
  proveedor?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsString()
  @MaxLength(200)
  firmador?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsString()
  @MaxLength(200)
  cliente?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsString()
  @MaxLength(200)
  procedencia?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsString()
  @MaxLength(120)
  municipio?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsString()
  @MaxLength(60)
  guia?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsInt()
  @Min(1)
  @Max(999999)
  lote?: number | null;

  @IsOptional() @IsInt() @Min(0) @Max(5000) novillo?: number;
  @IsOptional() @IsInt() @Min(0) @Max(5000) novilla?: number;
  @IsOptional() @IsInt() @Min(0) @Max(5000) vaca?: number;
  @IsOptional() @IsInt() @Min(0) @Max(5000) toro?: number;
  @IsOptional() @IsInt() @Min(0) @Max(5000) bufalo?: number;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsInt()
  @Min(0)
  @Max(999999)
  pielKg?: number | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999)
  pepKg?: number | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999)
  pecKg?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}
