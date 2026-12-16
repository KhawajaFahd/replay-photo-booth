export async function api(path, body) {
  const blob = body instanceof Blob;
  const res = await fetch(`/api/${path}`, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'x-booth': '1', 'content-type': blob ? 'image/jpeg' : 'application/json' },
    body: blob ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.reason ?? 'error'), { reason: data.reason ?? 'error', ...data });
  return data;
}
