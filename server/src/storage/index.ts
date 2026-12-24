import { InMemoryPlayerRepository, type PlayerRepository } from './repository.js';
import { SupabasePlayerRepository } from './supabaseRepository.js';

let activeRepo: PlayerRepository | null = null;

export function createRepositoryFromEnv(): PlayerRepository {
  const offlineFlag = process.env.OFFLINE !== 'false';
  const url = process.env.SUPABASE_URL?.trim() ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';

  if (!offlineFlag && url && serviceRoleKey) {
    activeRepo = new SupabasePlayerRepository(url, serviceRoleKey);
    return activeRepo;
  }

  if (!offlineFlag && (!url || !serviceRoleKey)) {
    console.warn(
      '[Storage] OFFLINE=false requested, but SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are missing. Falling back to in-memory guest store.'
    );
  }

  activeRepo = new InMemoryPlayerRepository();
  return activeRepo;
}

export function getRepository(): PlayerRepository {
  if (!activeRepo) {
    return createRepositoryFromEnv();
  }
  return activeRepo;
}

export type { PlayerRepository, SavedPlayerRecord, TransactionRecord, VerifiedAuthUser } from './repository.js';
export { InMemoryPlayerRepository } from './repository.js';
