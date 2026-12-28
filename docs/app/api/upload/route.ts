import { getPostHogClient } from "@/lib/posthog-server";
import { upload } from "@/lib/upload";

// Define upload routes with proper validation and lifecycle hooks
const uploadRouter = upload.createRouter({
  // Image upload route with size and format validation
  imageUpload: upload
    .image()
    .maxSize("5MB")
    .accept(["image/jpeg", "image/png", "image/webp"])
    .middleware(async ({ file, metadata }) => {
      console.log("Processing image upload:", file.name);
      return {
        ...metadata,
        userId: "demo-user", // Replace with actual auth
        uploadedAt: new Date().toISOString(),
        category: "images",
      };
    })
    .onComplete(async ({ file, publicUrl, metadata }) => {
      console.log(
        `Image upload complete: ${file.name} -> ${publicUrl}`,
        metadata,
      );
      const posthog = getPostHogClient();
      posthog.capture({
        distinctId: metadata.userId ?? "anonymous",
        event: "upload_completed_server",
        properties: {
          file_name: file.name,
          file_size_bytes: file.size,
          file_type: file.type,
          category: metadata.category,
          route: "imageUpload",
        },
      });
    }),

  // File upload route
  fileUpload: upload
    .file()
    .maxSize("10MB")
    .accept([
      "application/pdf",
      "application/msword",
      "text/plain",
      "image/*",
      "video/*",
    ])
    .middleware(async ({ file, metadata }) => {
      console.log("Processing file upload:", file.name);
      return {
        ...metadata,
        userId: "demo-user", // Replace with actual auth
        uploadedAt: new Date().toISOString(),
        category: "documents",
      };
    })
    .onComplete(async ({ file, publicUrl, metadata }) => {
      console.log(
        `File upload complete: ${file.name} -> ${publicUrl}`,
        metadata,
      );
      const posthog = getPostHogClient();
      posthog.capture({
        distinctId: metadata.userId ?? "anonymous",
        event: "upload_completed_server",
        properties: {
          file_name: file.name,
          file_size_bytes: file.size,
          file_type: file.type,
          category: metadata.category,
          route: "fileUpload",
        },
      });
    }),
});

// Export router type for enhanced client type inference
export type AppUploadRouter = typeof uploadRouter;

// Export the HTTP handlers
export const { GET, POST } = uploadRouter.handlers;
