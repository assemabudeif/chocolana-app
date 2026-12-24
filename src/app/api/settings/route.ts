import { errorResponse } from "@/lib/errors";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getStoreSettings, isWhatsappPlaceholderEnabled } from "@/lib/settings";

export const dynamic = "force-dynamic";

// Public store settings so checkout can show the delivery fee and total
// before confirmation. The server remains the pricing authority on POST /api/orders.
export async function GET() {
  try {
    const [settings, flags] = await Promise.all([getStoreSettings(), getFeatureFlags()]);
    return Response.json({
      settings,
      flags,
      whatsappPlaceholderEnabled: isWhatsappPlaceholderEnabled(),
    });
  } catch (err) { return errorResponse(err); }
}
