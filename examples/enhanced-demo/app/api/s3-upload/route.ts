/**
 * S3 Upload API Route
 *
 * This route uses the s3 instance from upload.ts
 * which automatically includes the configured provider and settings.
 */

import { upload } from "@/lib/upload";

// Define upload routes with simple, clear path configuration
const s3Router = upload.createRouter({
  // Image uploads: uploads/users/{userId}/images/{name}-{id}.jpg
  imageUpload: upload
    .image()
    .maxSize("1MB")
    .accept(["image/jpeg", "image/png", "image/webp"])
    .middleware(async ({ file, metadata }) => {
      console.log("Processing image upload:", file.name);
      // Add user context (in real app, get from auth)
      return {
        ...metadata,
        userId: "demo-user",
        uploadedAt: new Date().toISOString(),
        category: "images",
      };
    })
    .paths({
      // Owner first, so one prefix covers everything a user uploaded and
      // storage.keys.inScope(key, `uploads/users/${id}`) can check ownership.
      // Result: uploads/users/demo-user/images/photo-k3x9m2a7qp.jpg
      prefix: ({ metadata }) => `users/${metadata.userId}/images`,
      name: "unique",
    })
    .onComplete(async ({ file, publicUrl, metadata }) => {
      console.log(
        `Image upload complete: ${file.name} -> ${publicUrl}`,
        metadata,
      );

      // Here you could save to database, send notifications, etc.
      // await db.images.create({
      //   key,
      //   publicUrl,
      //   filename: file.name,
      //   size: file.size,
      //   userId: metadata.userId,
      //   category: metadata.category,
      // });
    })
    .onError(async ({ file, error }) => {
      console.error(`❌ Image upload failed: ${file.name}`, error);
    }),

  // Document uploads: uploads/users/{userId}/documents/{name}-{id}.pdf
  documentUpload: upload
    .file()
    .maxSize("10MB")
    .accept([
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
    ])
    .middleware(async ({ file, metadata }) => {
      console.log("Processing document upload:", file.name);
      return {
        ...metadata,
        userId: "demo-user",
        category: "documents",
        uploadedAt: new Date().toISOString(),
      };
    })
    .paths({
      // Result: uploads/users/demo-user/documents/report-k3x9m2a7qp.pdf
      prefix: ({ metadata }) => `users/${metadata.userId}/documents`,
      name: "unique",
    })
    .onComplete(async ({ file, publicUrl }) => {
      console.log(`Document uploaded: ${file.name} -> ${publicUrl}`);
    }),

  // Date-organized images: uploads/users/demo-user/gallery/2024/06/{name}-{id}.jpg
  galleryUpload: upload
    .image()
    .maxSize("5MB")
    .accept(["image/jpeg", "image/png", "image/webp"])
    .middleware(async ({ metadata }) => {
      return {
        ...metadata,
        userId: "demo-user",
        category: "gallery",
      };
    })
    .paths({
      prefix: ({ metadata }) => {
        const date = new Date();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        return `users/${metadata.userId}/gallery/${date.getFullYear()}/${month}`;
      },
      name: "unique",
    })
    .onComplete(async ({ file, publicUrl }) => {
      console.log(`Gallery image uploaded: ${file.name} -> ${publicUrl}`);
    }),

  // General uploads: uploads/users/{userId}/general/{name}-{id}.ext
  generalUpload: upload
    .file()
    .maxSize("20MB")
    .middleware(async ({ metadata }) => {
      return {
        ...metadata,
        userId: "demo-user",
        category: "general",
      };
    })
    .paths({
      prefix: ({ metadata }) => `users/${metadata.userId}/general`,
      name: "unique",
    })
    .onComplete(async ({ file, publicUrl }) => {
      console.log(`General file uploaded: ${file.name} -> ${publicUrl}`);
    }),
});

// Export router type for client-side usage
export type AppS3Router = typeof s3Router;

// Export the HTTP handlers
export const { GET, POST } = s3Router.handlers;
