import { Timestamp } from "firebase-admin/firestore";
export function serialize(id: string, data: Record<string, unknown> | undefined) {
  const out: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(data ?? {})) {
    out[k] = v instanceof Timestamp ? v.toDate().toISOString() : v;
  }
  return out;
}
