export function apiCacheSection(path: string): string | null
export function startApiCache(userId: number): void
export function stopApiCache(): void
export function watchApiCache(sections: string[], refresh: () => unknown | Promise<unknown>, host?: { renderRoot: DocumentFragment | HTMLElement }): () => void
