import { getPostHogClient } from "@/lib/posthog-server";
import { upload } from "@/lib/upload";

// The live demo. Anyone can use it, so it takes small images and nothing else.
const uploadRouter = upload.createRouter({
  imageUpload: upload
    .image()
    .maxSize("5MB")
    .accept(["image/jpeg", "image/png", "image/webp"])
    .middleware(async ({ metadata }) => {
      return {
        ...metadata,
        userId: "demo-user", // Replace with actual auth
        uploadedAt: new Date().toISOString(),
        category: "images",
      };
    })
    // Everyone shares this bucket, so two files called photo.jpg must not meet.
    .paths({ name: "unique" })
    .onComplete(async ({ file, metadata }) => {
      const posthog = getPostHogClient();
      posthog.capture({
        distinctId: metadata.userId ?? "anonymous",
        event: "upload_completed_server",
        properties: {
          file_size_bytes: file.size,
          file_type: file.type,
          category: metadata.category,
          route: "imageUpload",
        },
      });
    }),
});

// Export router type for enhanced client type inference
export type AppUploadRouter = typeof uploadRouter;

// Export the HTTP handlers
export const { GET, POST } = uploadRouter.handlers;
