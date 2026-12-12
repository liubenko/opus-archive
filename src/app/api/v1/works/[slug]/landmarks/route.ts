import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return apiOptions();
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  const client = createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const isNumeric = /^\d+$/.test(slug);
  const { data: workRow } = await (isNumeric
    ? client.from("works").select("id, slug, title").eq("id", Number(slug)).maybeSingle()
    : client.from("works").select("id, slug, title").eq("slug", slug).maybeSingle());

  if (!workRow) {
    return apiJson({ error: "Work not found." }, { status: 404 });
  }

  const url = new URL(req.url);
  const scoreFileIdParam = url.searchParams.get("score_file_id");
  const recordingIdParam = url.searchParams.get("recording_id");

  const [landmarksRes, scoreLandmarksRes, recTimesRes] = await Promise.all([
    client
      .from("work_landmarks")
      .select("*")
      .eq("work_id", workRow.id)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }),
    scoreFileIdParam && /^\d+$/.test(scoreFileIdParam)
      ? client
          .from("score_file_landmarks")
          .select("*")
          .eq("score_file_id", Number(scoreFileIdParam))
          .order("page_number", { ascending: true })
      : Promise.resolve({ data: [] }),
    recordingIdParam && /^\d+$/.test(recordingIdParam)
      ? client
          .from("recording_landmark_times")
          .select("*")
          .eq("recording_id", Number(recordingIdParam))
          .order("timestamp_seconds", { ascending: true })
      : Promise.resolve({ data: [] }),
  ]);

  return apiJson(
    {
      workId: workRow.id,
      landmarks: landmarksRes.data ?? [],
      scoreFileLandmarks: scoreLandmarksRes.data ?? [],
      recordingLandmarkTimes: recTimesRes.data ?? [],
    },
    { status: 200, privateNoStore: true }
  );
}
