export function getAllowedOrigins(): string[] {
  return Array.from(
    new Set(
      [
        process.env.APP_BASE_URL,
        process.env.WEB_URL,
        ...(process.env.CORS_ORIGINS?.split(',') ?? []),
        'http://localhost:3000',
      ]
        .filter((v): v is string => Boolean(v?.trim()))
        .map((v) => v.trim().replace(/\/+$/, '')),
    ),
  );
}
