/**
 * Enhanced Upload Client with Property-Based Access
 *
 * This implements enhanced property-based access pattern with per-route configuration
 * and client-side metadata support:
 *
 * const upload = createUploadClient<AppRouter>({ endpoint: "/api/upload" });
 *
 * // Simple usage (unchanged)
 * const { uploadFiles } = upload.imageUpload();
 *
 * // With per-route configuration
 * const { uploadFiles } = upload.imageUpload({
 *   onSuccess: (results) => console.log('Success!', results),
 *   onError: (error) => console.error('Error:', error),
 *   onProgress: (progress) => console.log('Progress:', progress)
 * });
 *
 * // With client-side metadata (new!)
 * await uploadFiles(files, {
 *   albumId: selectedAlbum.id,
 *   tags: ['vacation', 'summer'],
 *   visibility: 'private'
 * });
 */

"use client";

import { createClientProxy, type UploadClientConfig } from "../core/upload";
import { useUploadRoute } from "../hooks/use-upload-route";
import type {
  ClientConfig,
  InferClientRouter,
  UploadRouter,
  TypedRouteHook,
} from "../types";

// ========================================
// Enhanced Hook Implementation
// ========================================

/**
 * `useUploadRoute`, plus the name of the route.
 *
 * It spreads the hook's result rather than rebuilding it field by field, so
 * the property-based client can never lack something the hook has.
 */
function useTypedRoute(
  routeName: string,
  options: UploadClientConfig,
): TypedRouteHook {
  return { ...useUploadRoute(routeName, options), routeName };
}

// ========================================
// Type-Safe Client Factory
// ========================================

/**
 * Create a type-safe upload client with property-based access, per-route configuration,
 * and client-side metadata support.
 *
 * Following tRPC pattern, each route returns a hook factory function that accepts optional configuration.
 * This ensures React's rules of hooks are followed while maintaining type safety and flexibility.
 *
 * @template TRouter - The UploadRouter type from your server configuration
 * @param config - Client configuration with endpoint and optional defaults
 * @returns Type-safe client with property-based route access
 *
 * @example Basic usage
 * ```typescript
 * const upload = createUploadClient<AppRouter>({ endpoint: "/api/upload" });
 *
 * // Simple usage
 * const { uploadFiles, files } = upload.imageUpload();
 * await uploadFiles(selectedFiles);
 * ```
 *
 * @example With per-route callbacks
 * ```typescript
 * const { uploadFiles, files } = upload.imageUpload({
 *   onSuccess: (results) => console.log('Upload successful!', results),
 *   onError: (error) => console.error('Upload failed:', error),
 *   onProgress: (progress) => setProgress(progress)
 * });
 * ```
 *
 * @example With client-side metadata
 * ```typescript
 * const { uploadFiles } = upload.imageUpload();
 *
 * // Pass UI context as metadata
 * await uploadFiles(selectedFiles, {
 *   albumId: selectedAlbum.id,
 *   tags: ['vacation', 'beach'],
 *   visibility: 'private',
 *   category: 'travel'
 * });
 * ```
 *
 * @example Combined: callbacks + metadata
 * ```typescript
 * const { uploadFiles } = upload.productImages({
 *   onSuccess: (results) => {
 *     console.log('Product images uploaded:', results);
 *     updateProductGallery(results);
 *   }
 * });
 *
 * await uploadFiles(imageFiles, {
 *   productId: product.id,
 *   variantId: variant.id,
 *   imageType: 'gallery',
 *   sortOrder: existingImages.length + 1
 * });
 * ```
 *
 * @example With different endpoint
 * ```typescript
 * const { uploadFiles } = upload.secureUpload({
 *   endpoint: '/api/secure-upload',
 *   onSuccess: handleSecureUpload
 * });
 * ```
 *
 * @see {@link https://pushduck.org/docs/api/client/create-upload-client} for complete documentation
 * @see {@link https://pushduck.org/docs/guides/client-metadata} for metadata guide
 */
export function createUploadClient<TRouter extends UploadRouter<any>>(
  config: ClientConfig,
): InferClientRouter<TRouter> {
  return createClientProxy(config, useTypedRoute);
}
