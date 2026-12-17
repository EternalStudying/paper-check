import { health } from "../../../lib/server/access.ts";

export function GET() {
  const headers={"Cache-Control":"no-store"};
  try {
    health();
    return Response.json({ok:true},{headers});
  } catch {
    return Response.json({ok:false},{status:503,headers});
  }
}
