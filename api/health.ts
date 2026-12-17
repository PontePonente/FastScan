export async function GET() {
  return Response.json({
    status: "ok",
    mode: "cloud",
    service: "One Studio Editor Cloud (Vercel + Gemini)",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}
