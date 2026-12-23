import { errorResponse } from "@/lib/errors";
import { getStoreSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

// Public store settings so checkout can show the delivery fee and total
// before confirmation. The server remains the pricing authority on POST /api/orders.
export async function GET() {
  try {
    return Response.json({ settings: await getStoreSettings() });
  } catch (err) { return errorResponse(err); }
}
