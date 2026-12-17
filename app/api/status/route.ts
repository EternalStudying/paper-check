export function GET() {
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  return Response.json({mode:!key ? "local" : key === "mock" ? "mock" : "online"},
    {headers:{"Cache-Control":"no-store"}});
}
