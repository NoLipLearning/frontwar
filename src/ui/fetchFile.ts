/** A file of the game that did not arrive, after every try. */
export class MissingFile extends Error {
  constructor(readonly file: string, reason: string) {
    super(`${file}: ${reason}`);
  }
}

/** Waits before the second and third try, in milliseconds. */
const WAITS = [700, 2500];

/**
 * Fetches one of the game's own files (a path under public/). A dropped connection or a busy server gets
 * two more tries before the player is told; a file that is not there is not asked for again.
 */
export async function fetchFile(path: string, waits: readonly number[] = WAITS): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let reason: string;
    let lasting = false;
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
      if (response.ok) return response;
      reason = String(response.status);
      lasting = response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    if (lasting || attempt >= waits.length) throw new MissingFile(path, reason);
    await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
  }
}
