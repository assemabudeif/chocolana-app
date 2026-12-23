import { ApiError, badRequest } from './errors';

export type ProfilePatch = { displayName?: string; phone?: string | null };
export type AddressData = { label: string; city: 'Mallawi'; area: string; street: string; notes: string; isDefault: boolean };
export type AddressPatch = Partial<AddressData>;

function fields(value: unknown, allowed: readonly string[], allowEmpty = false): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('Body must be an object');
  const result = value as Record<string, unknown>;
  const keys = Object.keys(result);
  if (!allowEmpty && keys.length === 0) throw badRequest('At least one field is required');
  if (keys.some(k => !allowed.includes(k))) throw badRequest('Unsupported field');
  return result;
}
function text(value: unknown, name: string, max: number, empty = false): string {
  if (typeof value !== 'string') throw badRequest(`Invalid ${name}`);
  const trimmed = value.trim();
  if ((!empty && !trimmed) || trimmed.length > max) throw badRequest(`Invalid ${name}`);
  return trimmed;
}
export function normalizeEgyptianPhone(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > 32) throw badRequest('Invalid phone');
  const compact = value.trim().replace(/[\s-]/g, '');
  const local = compact.replace(/^\+20(?=1)/, '0').replace(/^0020(?=1)/, '0').replace(/^20(?=1)/, '0');
  if (!/^01[0125]\d{8}$/.test(local)) throw badRequest('Invalid Egyptian mobile number');
  return local;
}
export function parseProfilePatch(input: unknown): ProfilePatch {
  const b = fields(input, ['displayName', 'phone']);
  const out: ProfilePatch = {};
  if ('displayName' in b) out.displayName = text(b.displayName, 'displayName', 80);
  if ('phone' in b) out.phone = normalizeEgyptianPhone(b.phone);
  return out;
}
function city(value: unknown): 'Mallawi' {
  if (typeof value !== 'string' || !['mallawi', 'ملوي'].includes(value.trim().toLowerCase())) {
    throw new ApiError(400, 'DELIVERY_CITY_NOT_SUPPORTED', 'Delivery is available inside Mallawi only');
  }
  return 'Mallawi';
}
function bool(value: unknown): boolean { if(typeof value !== 'boolean') throw badRequest('isDefault must be a boolean'); return value; }
const allowed = ['label', 'city', 'area', 'street', 'notes', 'isDefault'] as const;
export function parseAddressCreate(input: unknown): AddressData {
  const b = fields(input, allowed);
  return {label:text(b.label,'label',40), city:city(b.city), area:text(b.area,'area',80),street:text(b.street,'street',160),notes:'notes' in b?text(b.notes,'notes',300,true):'',isDefault:'isDefault' in b?bool(b.isDefault):false};
}
export function parseAddressPatch(input: unknown): AddressPatch {
  const b = fields(input, allowed); const out: AddressPatch = {};
  if ('label' in b) out.label=text(b.label,'label',40);
  if ('city' in b) out.city=city(b.city);
  if ('area' in b) out.area=text(b.area,'area',80);
  if ('street' in b) out.street=text(b.street,'street',160);
  if ('notes' in b) out.notes=text(b.notes,'notes',300,true);
  if ('isDefault' in b) out.isDefault=bool(b.isDefault);
  return out;
}
export function validateAddressId(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw badRequest('Invalid address id');
  return value;
}
export function parseDeletionRequest(input: unknown) { fields(input, [], true); }
