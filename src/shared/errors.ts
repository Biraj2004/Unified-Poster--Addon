export type ErrorCategory =
  | "invalid_request"
  | "unsupported_type"
  | "unsupported_shape"
  | "missing_identity"
  | "conflicting_identity"
  | "mapping_unavailable"
  | "artwork_unavailable"
  | "logo_unavailable"
  | "invalid_image"
  | "provider_timeout"
  | "provider_rate_limited"
  | "renderer_unavailable"
  | "quota_exhausted"
  | "storage_unavailable"
  | "auth_failed";

export class UnifiedPosterError extends Error {
  readonly category: ErrorCategory;
  readonly httpStatus: number;
  readonly retryable: boolean;

  constructor(
    category: ErrorCategory,
    message: string,
    options: { httpStatus?: number; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = "UnifiedPosterError";
    this.category = category;
    this.httpStatus = options.httpStatus ?? defaultStatusForCategory(category);
    this.retryable = options.retryable ?? isRetryableCategory(category);
  }
}

export function defaultStatusForCategory(category: ErrorCategory): number {
  switch (category) {
    case "invalid_request":
    case "unsupported_type":
    case "unsupported_shape":
    case "missing_identity":
      return 400;
    case "auth_failed":
      return 403;
    case "mapping_unavailable":
    case "artwork_unavailable":
    case "logo_unavailable":
      return 404;
    case "conflicting_identity":
      return 409;
    case "provider_rate_limited":
    case "quota_exhausted":
      return 429;
    case "invalid_image":
      return 502;
    case "renderer_unavailable":
    case "storage_unavailable":
      return 503;
    case "provider_timeout":
      return 504;
  }
}

export function isRetryableCategory(category: ErrorCategory): boolean {
  return (
    category === "provider_timeout" ||
    category === "provider_rate_limited" ||
    category === "renderer_unavailable" ||
    category === "storage_unavailable"
  );
}
