import { supabase } from "@/lib/supabase";
import { apiError, apiJson, apiOptions } from "@/lib/api";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

/**
 * GET /api/v1/scores/share/[code]
 * Resolves an unlisted or public share code (e.g. from a stand partner's QR code
 * or teacher link) and returns the layer metadata, canonical score_file, and all pages.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const shareCode = code?.trim();
  if (!shareCode || shareCode.length < 4 || shareCode.length > 64) {
    return apiError("Invalid share code", 400);
  }

  const { data, error } = await supabase.rpc("get_shared_score_layer", {
    p_share_code: shareCode,
  });

  if (error) return apiError(error.message, 500);
  if (!data) {
    return apiError("Shared score layer not found or is private", 404);
  }

  return apiJson(data, { privateNoStore: true });
}
