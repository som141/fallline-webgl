export class ApiError extends Error {
  constructor(message, status = 0, code = 'NETWORK_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(url, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method,
      cache: 'no-store',
      signal: controller.signal,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = response.headers.get('content-type')?.includes('json');
    const data = json ? await response.json() : null;
    if (!response.ok) {
      throw new ApiError(data?.message ?? `서버 요청이 실패했습니다 (HTTP ${response.status}).`,
        response.status, data?.code ?? 'HTTP_ERROR');
    }
    if (!data) throw new ApiError('서버 응답을 읽을 수 없습니다.');
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted) throw new ApiError('서버 응답 시간이 초과되었습니다.');
    throw new ApiError('서버에 연결할 수 없습니다. 연결을 확인해 주세요.');
  } finally {
    clearTimeout(timeout);
  }
}

export const startGame = nickname => request('/api/games', { method: 'POST', body: { nickname } });
export const submitResult = (gameId, body) => request(`/api/games/${encodeURIComponent(gameId)}/result`, { method: 'PUT', body });
export const leaderboard = () => request('/api/leaderboard');
export const allRecords = () => request('/api/records');
export const personalRecords = nickname => request(`/api/records?${new URLSearchParams({ nickname })}`);
export const health = () => request('/api/health');
