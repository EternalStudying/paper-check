import { access, serviceMode } from "../../../lib/server/access.ts";

export function GET(request?:Request) {
  const headers={"Cache-Control":"private, no-store","Vary":"Cookie"};
  try {
    return Response.json({mode:serviceMode(), access:request && access(request)},{headers});
  } catch {
    return Response.json({mode:"local"},{headers,status:503});
  }
}
