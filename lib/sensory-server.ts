import "server-only";
import { cookies } from "next/headers";
import { parseSensory, SENSORY_COOKIE } from "./sensory";

export async function getSensory() {
  return parseSensory((await cookies()).get(SENSORY_COOKIE)?.value);
}
