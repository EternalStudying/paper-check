import { login, logout, verifyRequest } from "../../../lib/server/access.ts";
import { failure, requestBody, required } from "../../../lib/server/api.ts";

function changed(cookie:string) {
  return new Response(null,{status:204,headers:{"Set-Cookie":cookie,"Cache-Control":"private, no-store"}});
}

export async function POST(req:Request) {
  try {
    verifyRequest(req);
    const body=await requestBody(req,1024);
    return changed(login(req,required(body.code,128,"请填写访问码。")));
  } catch (error) { return failure(error); }
}

export function DELETE(req:Request) {
  try {
    verifyRequest(req);
    return changed(logout(req));
  } catch (error) { return failure(error); }
}
