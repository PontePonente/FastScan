export async function GET() {
  return Response.json({
    status: "ok",
    mode: "cloud",
    service: "FastScanAI Cloud (Vercel + Gemini)",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}
