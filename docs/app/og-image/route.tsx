import { shareImage } from "@/lib/og";

export const dynamic = "force-static";

export function GET() {
  return shareImage("File uploads that skip your server");
}
