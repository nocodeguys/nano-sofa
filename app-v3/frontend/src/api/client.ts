/* Typed calls to our server. Paths, bodies and answers come from schema.d.ts,
   which `npm run types` makes from the Python code. */
import createClient from "openapi-fetch";
import type { paths } from "./schema";

/** Every failed call becomes this: Polish text for the person, a code for the page. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly detail = "",
  ) {
    super(message);
  }
}

export const LOGIN_NEEDED = "nano:login-needed";

export const api = createClient<paths>({ baseUrl: "", credentials: "same-origin" });

function toError(status: number, body: unknown): ApiError {
  const data = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const text = typeof data.error === "string" ? data.error : "";
  const code = typeof data.error_code === "string" ? data.error_code : `HTTP_${status}`;
  if (status === 401 && code === "LOGIN_REQUIRED") window.dispatchEvent(new Event(LOGIN_NEEDED));
  const fallback =
    status >= 500 ? "Serwer nie odpowiada. Spróbuj ponownie za chwilę." : "Nie udało się wykonać operacji.";
  return new ApiError(
    text || fallback,
    code,
    status,
    typeof data.detail_en === "string" ? data.detail_en : "",
  );
}

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** `const batch = await call(api.GET("/api/batches/{batch_id}", …))`: the data, or a thrown ApiError. */
export async function call<T>(request: Promise<Answer<T>>): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await request;
  } catch {
    throw new ApiError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.", "NETWORK", 0);
  }
  if (!answer.response.ok) throw toError(answer.response.status, answer.error);
  return answer.data as T;
}

/** Form uploads need progress, which fetch cannot report. */
export function sendFile<T>(
  url: string,
  form: FormData,
  onProgress?: (share: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.responseType = "json";
    request.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    request.onload = () =>
      request.status < 400
        ? resolve(request.response as T)
        : reject(toError(request.status, request.response));
    request.onerror = () =>
      reject(new ApiError("Przerwane połączenie podczas wysyłania zdjęcia.", "NETWORK", 0));
    request.onabort = () => reject(new DOMException("aborted", "AbortError"));
    signal?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(form);
  });
}
