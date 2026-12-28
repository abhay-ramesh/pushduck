import type { AppUploadRouter } from "@/app/api/upload/route";
import { createUploadClient } from "pushduck/client";

/** The client behind the site's live demo. */
export const upload = createUploadClient<AppUploadRouter>({
  endpoint: "/api/upload",
});
